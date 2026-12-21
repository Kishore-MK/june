import type { Metadata } from "next";
import Link from "next/link";
import { PRIVACY_CONTACT, PRIVACY_CONTACT_LABEL, PRIVACY_UPDATED } from "@/site/config";
import s from "@/site/prose.module.css";
import { SunMark } from "@/site/SunMark";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What June keeps, what it never keeps, and how to delete it.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <div className={s.page}>
      <nav className={s.nav} aria-label="Site">
        <Link href="/" className={s.brand}>
          <SunMark size={26} />
          June
        </Link>
      </nav>

      <main className={s.article}>
        <h1>Privacy</h1>
        <p className={s.lede}>Short and plain. June keeps only what it needs to help you post.</p>

        <h2>What June keeps</h2>
        <ul>
          <li>Your public X and Instagram handles.</li>
          <li>
            Your Monid key, encrypted. June uses it only to fetch public posts and trends for you.
          </li>
          <li>
            The drafts June writes with you, and whether you posted them. You can see them all on{" "}
            <Link href="/dashboard">your dashboard</Link>.
          </li>
          <li>Stats on your public posts (likes, replies, shares), so June learns what works.</li>
          <li>The rules you say Yes to, and the ones you say No to, so June never asks twice.</li>
          <li>A short note on your writing voice, made from your public posts.</li>
        </ul>

        <h2>What June never keeps</h2>
        <ul>
          <li>Passwords. June never asks for them.</li>
          <li>Your chats. June only sees what Claude sends it when you use June.</li>
        </ul>

        <h2>June never posts for you</h2>
        <p>
          &ldquo;Post on X&rdquo; opens X with your text filled in. You tap Post. June has no way to
          post on its own.
        </p>

        <h2>Who else is involved</h2>
        <ul>
          <li>Monid fetches public posts with your key and charges your Monid credit.</li>
          <li>Claude runs your chat, under Anthropic&rsquo;s terms.</li>
          <li>Our hosting and database providers store June&rsquo;s data.</li>
          <li>We never sell your data or use it for ads.</li>
        </ul>

        <h2>Delete everything</h2>
        <p>
          To stop June: in Claude, open Settings, then Connectors, and remove June, or tap
          &ldquo;Sign Claude out of June&rdquo; on <Link href="/dashboard">your dashboard</Link>. To
          delete your data, email <a href={PRIVACY_CONTACT}>{PRIVACY_CONTACT_LABEL}</a> and we will
          delete it and confirm.
        </p>

        <p className={s.note}>Last updated {PRIVACY_UPDATED}.</p>
      </main>
    </div>
  );
}
