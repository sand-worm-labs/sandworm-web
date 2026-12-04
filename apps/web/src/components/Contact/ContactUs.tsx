import { supportContacts } from "@/data/socialLinks";

// Every way to reach us, for when something went wrong
export function ContactUs() {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold text-ink-900 dark:text-ink-100">
        Need help?
      </span>
      <p className="text-sm text-ink-500 dark:text-ink-300">
        Call or message us and we&apos;ll solve whatever problem you have:
      </p>
      <div className="flex flex-wrap gap-2">
        {supportContacts.map(contact => (
          <a
            key={contact.href}
            href={contact.href}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-border-secondary px-3 py-1.5 text-sm font-medium hover:border-primary dark:border-border-tertiary"
          >
            {contact.label}
          </a>
        ))}
      </div>
    </div>
  );
}
