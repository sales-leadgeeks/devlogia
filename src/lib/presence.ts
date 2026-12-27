import { readShared, writeShared } from "@/lib/shared-cache";
import { logger } from "@/lib/logger";
import { initRedis } from "@/lib/redis";

/** Browsers report every 15 seconds. After three missed reports somebody counts as gone. */
export const HEARTBEAT_MS = 15_000;
const GONE_AFTER_SECONDS = 45;

export type PresenceState = "viewing" | "editing";
export type PresentPerson = { readonly userId: string; readonly name: string; readonly state: PresenceState };
type Stored = PresentPerson & { readonly at: number };

const placeKey = (place: string) => `presence:place:${place}`;
const personKey = (userId: string) => `presence:person:${userId}`;
const isHere = ({ at }: Stored, now: number) => now - at < GONE_AFTER_SECONDS * 1_000;

/** Used without Redis, for a site that runs as one process. */
const memory = new Map<string, Map<string, Stored>>();

function parse(value: string): Stored | null {
  try {
    return JSON.parse(value) as Stored;
  } catch {
    return null;
  }
}

/** Notes that somebody is at a place, such as "post:123", and returns who else is there. */
export async function arrive(place: string, person: PresentPerson, now = Date.now()): Promise<PresentPerson[]> {
  const stored: Stored = { ...person, at: now };
  await writeShared(personKey(person.userId), { place, state: person.state }, GONE_AFTER_SECONDS);

  let everybody: Stored[];
  const redis = await initRedis();
  try {
    if (redis) {
      const key = placeKey(place);
      // One hash per place: reading it costs one request, however many people there are.
      const results = await redis.multi().hset(key, person.userId, JSON.stringify(stored)).expire(key, GONE_AFTER_SECONDS).hgetall(key).exec();
      const fields = (results?.[2]?.[1] ?? {}) as Record<string, string>;
      everybody = Object.values(fields).flatMap((value) => parse(value) ?? []);
      const gone = everybody.filter((other) => !isHere(other, now)).map(({ userId }) => userId);
      if (gone.length > 0) {
        await redis.hdel(key, ...gone);
      }
    } else {
      const people = memory.get(place) ?? new Map<string, Stored>();
      people.set(person.userId, stored);
      for (const [userId, other] of people) {
        if (!isHere(other, now)) {
          people.delete(userId);
        }
      }
      memory.set(place, people);
      everybody = [...people.values()];
    }
  } catch (error) {
    // Nobody should be kept from writing because this does not work.
    logger.warn({ err: error }, "Could not note who is here");
    return [];
  }
  return everybody
    .filter((other) => other.userId !== person.userId && isHere(other, now))
    .map(({ userId, name, state }) => ({ userId, name, state }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Somebody closed the page. Without this they would stay for up to 45 seconds. */
export async function leave(place: string, userId: string) {
  memory.get(place)?.delete(userId);
  try {
    const redis = await initRedis();
    await redis?.hdel(placeKey(place), userId);
  } catch (error) {
    logger.warn({ err: error }, "Could not note that somebody left");
  }
}

export type Whereabouts = { readonly place: string; readonly state: PresenceState };

/** Where people are right now, for those who are somewhere. */
export async function whereAre(userIds: readonly string[]): Promise<Map<string, Whereabouts>> {
  const found = await Promise.all(userIds.map(async (userId) => [userId, await readShared<Whereabouts>(personKey(userId))] as const));
  return new Map(found.flatMap(([userId, place]) => (place ? [[userId, place] as const] : [])));
}
