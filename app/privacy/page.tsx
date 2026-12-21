import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { PRIVACY_CONTACT, PRIVACY_CONTACT_LABEL, PRIVACY_UPDATED } from "@/site/config";
import s from "@/site/prose.module.css";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What June keeps, what it never keeps, and how to delete it.",
  alternates: { canonical: "/privacy" },
};

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={s.row}>
      <h2 className={s.rowTitle}>{title}</h2>
      <div className={s.rowBody}>{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  return (
    <div className={s.page}>
      <header className={s.nav}>
        <Link href="/" className={s.brand}>
          June
        </Link>
        <nav className={s.navLinks} aria-label="Site">
          <Link href="/dashboard" className={s.navLink}>
            Dashboard
          </Link>
          <Link href="/signin" className={s.navLink}>
            Sign in
          </Link>
        </nav>
      </header>

      <main className={s.main}>
        <div className={s.head}>
          <h1 className={s.title}>Privacy</h1>
          <p className={s.lede}>Short and plain. June keeps only what it needs to help you post.</p>
        </div>

        <div className={s.sheet}>
          <Row title="What June keeps">
            <ul>
              <li>
                Your June account: your name, your username and your password. The password is
                stored as a one-way hash, never as plain text.
              </li>
              <li>Your public X and Instagram handles.</li>
              <li>
                Your Monid key, encrypted. It is a setting on your dashboard, not your login. June
                uses it only to fetch public posts and trends for you.
              </li>
              <li>
                The ideas June writes with you, and whether you posted them. You can see them all on{" "}
                <Link href="/dashboard">your dashboard</Link>.
              </li>
              <li>
                Stats on your public posts (likes, replies, shares), so June learns what works.
              </li>
              <li>
                The rules you say Yes to, and the ones you say No to, so June never asks twice.
              </li>
              <li>A short note on your writing voice, made from your public posts.</li>
            </ul>
          </Row>

          <Row title="What June never keeps">
            <ul>
              <li>Your X or Instagram passwords. June never asks for them.</li>
              <li>Your chats. June only sees what Claude sends it when you use June.</li>
            </ul>
          </Row>

          <Row title="June never posts for you">
            <p>
              &ldquo;Open in X&rdquo; opens X with your text filled in, and &ldquo;Copy for
              Instagram&rdquo; copies it for you. You tap post. June has no way to post on its own.
            </p>
          </Row>

          <Row title="Who else is involved">
            <ul>
              <li>Monid fetches public posts with your key and charges your Monid credit.</li>
              <li>Claude runs your chat, under Anthropic&rsquo;s terms.</li>
              <li>Our hosting and database providers store June&rsquo;s data.</li>
              <li>We never sell your data or use it for ads.</li>
            </ul>
          </Row>

          <Row title="Delete everything">
            <p>
              To stop June: in Claude, open Settings, then Connectors, and remove June, or sign
              Claude out of June from <Link href="/dashboard">your dashboard</Link>. To delete your
              data, email <a href={PRIVACY_CONTACT}>{PRIVACY_CONTACT_LABEL}</a> and we will delete
              it and confirm.
            </p>
          </Row>
        </div>

        <p className={s.note}>Last updated {PRIVACY_UPDATED}.</p>
      </main>
    </div>
  );
}
