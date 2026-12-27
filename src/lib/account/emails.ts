import type { EmailMessage } from "@/lib/email";
import { siteConfig } from "@/lib/seo";

/** The texts of all account emails, in one place so that they sound alike. */

const NOT_YOU = "If this was not you, reset your password and tell an administrator.";
const forgotUrl = () => `${siteConfig.url}/admin/forgot-password`;

export const passwordResetEmail = (url: string): EmailMessage => ({
  subject: `Reset your ${siteConfig.name} password`,
  heading: "Choose a new password",
  paragraphs: ["Somebody asked to reset the password of your account. The link works once, for 30 minutes."],
  action: { label: "Choose a new password", url },
  footer: "If you did not ask for this, you can ignore this email. Your password stays the same.",
});

export const inviteEmail = (url: string, inviter: string, role: string): EmailMessage => ({
  subject: `${inviter} invited you to ${siteConfig.name}`,
  heading: `Join ${siteConfig.name}`,
  paragraphs: [`${inviter} invited you to work on ${siteConfig.name} as ${role}. The link works once, for seven days.`],
  action: { label: "Accept the invite", url },
  footer: "If you did not expect this invite, you can ignore it.",
});

export const verifyEmailEmail = (url: string): EmailMessage => ({
  subject: `Confirm your email address for ${siteConfig.name}`,
  heading: "Confirm your email address",
  paragraphs: ["Your account uses this address once you confirm it. The link works for 24 hours."],
  action: { label: "Confirm the address", url },
  footer: "If you did not enter this address, you can ignore this email.",
});

export const emailChangedEmail = (newAddress: string): EmailMessage => ({
  subject: `Your ${siteConfig.name} email address was changed`,
  heading: "Your email address was changed",
  paragraphs: [`Your account now uses ${newAddress}. This is the last email to the old address.`],
  footer: "If this was not you, tell an administrator right away.",
});

export const passwordChangedEmail = (): EmailMessage => ({
  subject: `Your ${siteConfig.name} password was changed`,
  heading: "Your password was changed",
  paragraphs: ["All other devices were signed out."],
  action: { label: "Reset the password", url: forgotUrl() },
  footer: NOT_YOU,
});

export const accountLockedEmail = (): EmailMessage => ({
  subject: `Failed sign-ins to your ${siteConfig.name} account`,
  heading: "Somebody entered a wrong password several times",
  paragraphs: [
    "Your account does not accept sign-ins for a short while. The pause gets longer with every further attempt.",
    "If you forgot your password, you can choose a new one. That ends the pause as well.",
  ],
  action: { label: "Reset the password", url: forgotUrl() },
  footer: "If this was not you, your password kept them out. There is nothing you have to do.",
});

export const mfaChangedEmail = (isOn: boolean): EmailMessage => ({
  subject: `Two-factor authentication was turned ${isOn ? "on" : "off"}`,
  heading: `Two-factor authentication is ${isOn ? "on" : "off"}`,
  paragraphs: [
    isOn
      ? "From now on you need a code from your app to sign in. Keep the recovery codes in a safe place."
      : "Your password alone is enough to sign in now.",
  ],
  footer: NOT_YOU,
});

export const accountDeletedEmail = (): EmailMessage => ({
  subject: `Your ${siteConfig.name} account was deleted`,
  heading: "Your account was deleted",
  paragraphs: [
    "Your name, address, profile and devices are gone. Articles and comments you wrote stay on the site without your name.",
    "This is the last email about your account.",
  ],
  footer: "If this was not you, somebody knew your password. Change it wherever you used the same one, and tell the people who run the site.",
});
