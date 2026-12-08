import { FaGithub, FaDiscord, FaTwitter } from "react-icons/fa";

import type { SocialLink } from "@/types/link";

export const socialLinks: SocialLink[] = [
  { name: "GitHub", icon: FaGithub, href: "https://github.com/sand-worm-labs" },
  { name: "Discord", icon: FaDiscord, href: "https://discord.gg/pftQtpcjK2" },
  { name: "Twitter", icon: FaTwitter, href: "https://x.com/sandwormlabs" },
];

// Where people reach us when something goes wrong (a payment, a plan, credits)
export const supportContacts = [
  {
    label: "Email sandwormlabs@gmail.com",
    href: "mailto:sandwormlabs@gmail.com",
  },
  { label: "Telegram @ceeriil", href: "https://t.me/ceeriil" },
  { label: "Telegram @devdanhiel", href: "https://t.me/devdanhiel" },
  { label: "Discord", href: "https://discord.gg/pftQtpcjK2" },
];
