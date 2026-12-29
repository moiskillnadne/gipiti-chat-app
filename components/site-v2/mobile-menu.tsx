"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { Dialog } from "radix-ui";
import { type ReactElement, useState } from "react";

import { TrackedLink } from "@/components/analytics/tracked-link";
import { landingV2Header } from "@/lib/marketing/landing-v2-content";
import type { SiteNavLink } from "@/lib/marketing/site-v2-content";

import styles from "./header.module.css";
import shared from "./shared.module.css";

export const MobileMenu = ({
  links,
}: {
  links: readonly SiteNavLink[];
}): ReactElement => {
  const [isOpen, setIsOpen] = useState(false);
  const close = (): void => setIsOpen(false);

  return (
    <Dialog.Root onOpenChange={setIsOpen} open={isOpen}>
      <Dialog.Trigger
        aria-label={landingV2Header.openMenu}
        className={styles.burger}
      >
        <Menu aria-hidden="true" size={20} />
      </Dialog.Trigger>
      <Dialog.Portal>
        {/* Radix mounts its page scroll lock with the overlay. */}
        <Dialog.Overlay className="fixed inset-0 z-50 bg-paper" />
        <Dialog.Content aria-describedby={undefined} className={styles.menu}>
          <Dialog.Title className="sr-only">
            {landingV2Header.menuTitle}
          </Dialog.Title>
          <div className={styles.menuTop}>
            <span className={styles.brand}>{landingV2Header.brand}</span>
            <Dialog.Close
              aria-label={landingV2Header.closeMenu}
              className="grid size-11 cursor-pointer place-items-center rounded-full bg-paper-2"
            >
              <X aria-hidden="true" size={20} />
            </Dialog.Close>
          </div>
          <nav
            aria-label={landingV2Header.navLabel}
            className={styles.menuLinks}
          >
            {links.map((link) => (
              <Link
                href={link.href}
                key={link.href}
                onClick={close}
                prefetch={false}
              >
                {link.label}
              </Link>
            ))}
          </nav>
          <div className={styles.menuActions}>
            <TrackedLink
              className={shared.button}
              href="/register"
              onClick={close}
              placement="landing_mobile_menu"
              prefetch={false}
            >
              {landingV2Header.register}
            </TrackedLink>
            <Link
              className={`${shared.button} bg-paper-2! text-ink!`}
              href="/login"
              onClick={close}
              prefetch={false}
            >
              {landingV2Header.login}
            </Link>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
