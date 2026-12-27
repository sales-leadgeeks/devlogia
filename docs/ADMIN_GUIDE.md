# Guide

How to write, review, publish and run a site with Devlogia. The console is at `/admin`. What you see there depends on your role, so do not wonder when something is missing: [Roles and permissions](AUTHORIZATION.md) has the whole table.

| Role | In short |
| --- | --- |
| Writer | Writes articles and hands them in. Sees only their own drafts |
| Editor | Changes everything that is written, reviews it, and decides what goes live |
| Administrator | Runs the site: settings of jobs, newsletter, imports, API keys. Can publish without a review |
| Owner | Everything, including accounts and settings |
| Viewer | Reads all content, drafts included, and the statistics. Changes nothing |

There is also the tenant administrator, who manages accounts, workspaces and payments.

## Your account

Nobody can register. Somebody invites you, and you get an email with a link. Choose a password with at least twelve characters, or sign in with GitHub or Google if the site offers it.

Under your name at the bottom of the menu you can:

- turn on **two-factor sign-in**. Any authenticator app works. Keep the recovery codes somewhere safe: each works once when your phone is gone
- see **where you are signed in**, and sign out everywhere
- set your name, picture and a short text for your author page
- download your data, or delete your account. Your articles stay, without your name

Forgot your password? The sign-in page has a link. If the site sends no emails, the owner can create a reset link for you under **Users**.

## Writing

**Posts** → **New post**. The editor saves a draft by itself while you type. If the connection is gone, it keeps your text in the browser and offers it the next time.

- **Write** in Markdown. The buttons above the text insert what you need, `Ctrl+B` and `Ctrl+I` work, and pictures can be pasted or dropped.
- **Preview** shows what readers will see. Only buttons such as "Copy" are missing.
- The **address** (slug) comes from the title. After publishing, change it only for a good reason: old links break.
- The **summary** appears in lists, search results and social networks.
- **Tags** make topics. Separate them with commas.
- A **series** puts articles in an order. Type a new name to start one.
- **Search and sharing** has the title and picture for search engines, if they should differ.

Besides Markdown there are two things for articles:

```mdx
<Callout type="warning" title="Careful">
This cannot be undone.
</Callout>
```

`type` is `info`, `success` or `warning`. And code blocks marked `js` or `ts` get a button that runs them in the reader's browser, in a closed frame without access to the site.

If somebody else saves the article while you write, the editor says "Somebody else changed this post", shows both versions, and lets you decide field by field. Nothing gets lost.

**Revision history** lists what was saved. Compare a version with your text, or go back to it. The address of a live article stays as it is.

### Help from AI

When a provider is set up, you find the tools next to the text: drafts, going on, better sentences, titles and summaries, an outline. They only suggest. Read what they write: they invent things. Your use counts towards a monthly limit.

### Other languages

An article is written in English or Indonesian. **Languages**, next to the text, adds the other one. A translation has its own review and goes live by itself. When the original changes, the translation is marked as out of date.

## From a draft to readers

```
Draft → In review → Approved → Published
            ↓           ↓
    Changes requested   Scheduled → Published
```

1. The writer chooses **Submit for review**.
2. An editor finds it under **Reviews**, reads it, and approves it or asks for changes with a note. Nobody can approve their own article.
3. **Publish** it now, or **Schedule** it. The time is in your own time zone.

Administrators can publish without a review. The audit log keeps a note of it.

New articles go to newsletter subscribers about ten minutes after they are published, unless this is turned off in the settings. Until then you can stop it under **Newsletter**, one by one or all at once. What was stopped is left out of the weekly summary as well. **Unpublish** takes an article back to draft. It disappears at once, but emails cannot be taken back.

Pages such as "About" work the same way under **Pages**. The address of the page decides where it appears. For `about`, `privacy` and `terms` there are texts to start from. They are templates, they say so, and search engines do not see them. Have the legal ones checked before you publish them.

## Readers

- **Comments** wait for approval by default. Spam is sorted out by itself; look at it from time to time. Writers moderate the comments on their own articles. In the settings you can approve people automatically who had a comment approved before, or close comments after some days.
- **Notes** are private messages from readers about an article.
- **Newsletter** shows subscribers and what was sent. Subscribers confirm their address and choose between every article and a weekly summary. Export the list when you want to move to another service.
- **Analytics** counts views and visitors, how far people read, and where they came from. People who are signed in are not counted. Numbers start when this version was installed.
- **Topics** groups your articles by meaning once a day, if an AI provider for that is set up.

## Running the site

**Users** (owner). Invite people, change their role, reset their two-factor sign-in, or deactivate them. Deactivating is better than deleting: it ends all their sessions and API keys at once, and can be undone. The last owner cannot be removed.

**Settings** (owner). Comments, the address for the contact form, the newsletter, AI and its limits, and how long things are kept.

**System** (administrator). Everything that happens by itself, when it ran, and what waits. A yellow note at the top means that nothing starts the jobs. Then scheduled articles do not appear: see [Jobs](OPERATIONS.md#jobs).

**Import and export** (administrator).
- *Import* takes the export file of WordPress (`.xml`) or Ghost (`.json`), or a ZIP with Markdown files. First it only reads and shows what will happen. Then it creates articles, pages, tags and approved comments, and copies pictures. If you run it again, nothing comes twice. The check also says when an address is taken here, for example because the file is an export of this very site, and offers to leave those entries out. Close the page if you like; it goes on.
- *Export* gives you everything as Markdown and JSON in one ZIP file.

**API keys** (administrator). A key acts for the person who made it, within the scopes you choose. You see it once. Revoke keys nobody uses any more; the list shows when each was used last.

**Webhooks** (administrator). What was sent to other systems when something was published, changed or taken offline, and what failed. You can send something again. The addresses are set on the server (`WEBHOOKS_OUTBOUND_URLS`).

**AI usage** (administrator). Who uses how much, and a limit per person.

**Audit** (owner and tenant administrator). Who changed what, and when.

## When something is wrong

| What you see | What to do |
| --- | --- |
| "Somebody else changed this post" | Your text is still there. Compare the two versions and choose what to keep |
| An article does not appear at its time | Look at **System**. If the jobs are late, the scheduler of the server stopped |
| No emails arrive | **System** → Queues. If emails wait or were given up, the email service of the server has a problem |
| "Something went wrong" with a code | Send the code to whoever runs the server. It is in the log |
| You are signed out all the time | [Sign-in problems](AUTH_TROUBLESHOOTING.md) |
