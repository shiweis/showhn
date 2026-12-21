import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "About",
  description:
    "The story behind HN Showcase — from a 2011 weekend hack to an AI-powered visual gallery for Show HN.",
  alternates: { canonical: "https://hnshowcase.com/about" },
  openGraph: {
    title: "About — HN Showcase",
    description:
      "The story behind HN Showcase — from a 2011 weekend hack to an AI-powered visual gallery for Show HN.",
    url: "https://hnshowcase.com/about",
    images: [{ url: "https://hnshowcase.com/og-image.png", width: 1200, height: 630 }],
  },
};

export default function AboutPage() {
  return (
    <article className="max-w-2xl mx-auto space-y-12 py-4">
      {/* Hero */}
      <header className="-mx-4 sm:-mx-6 lg:-mx-8 px-4 sm:px-6 lg:px-8 py-10 rounded-xl bg-gradient-to-br from-primary/5 via-accent/30 to-primary/5 border border-border/50">
        <div className="max-w-2xl mx-auto">
          <p className="text-xs font-medium text-primary uppercase tracking-widest mb-3">Est. 2011</p>
          <h1 className="text-3xl font-display font-bold tracking-tight sm:text-4xl mb-4">
            About HN Showcase
          </h1>
          <p className="text-lg text-muted-foreground leading-relaxed">
            A visual gallery for Show HN projects — originally built as a weekend
            hack in 2011, rebuilt in 2026 with AI scoring, live screenshots, and
            daily digests.
          </p>
        </div>
      </header>

      {/* Origin */}
      <section className="space-y-4">
        <h2 className="text-xl font-display font-bold tracking-tight">
          The Original (2011–2012)
        </h2>
        <p className="text-muted-foreground leading-relaxed">
          HN Showcase started as a weekend project by{" "}
          <a
            href="https://news.ycombinator.com/user?id=ssong"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            ssong
          </a>{" "}
          and{" "}
          <a
            href="https://news.ycombinator.com/user?id=nnythm"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            nnythm
          </a>{" "}
          in{" "}
          <a
            href="https://news.ycombinator.com/item?id=2843490"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            August 2011
          </a>. The idea was simple: Show HN posts are some of the
          best parts of Hacker News, but there was no good way to browse them
          visually. We built a thumbnail gallery using the HN Search API,
          Pyramid, jQuery, and url2png.
        </p>
        <p className="text-muted-foreground leading-relaxed">
          The{" "}
          <a
            href="https://news.ycombinator.com/item?id=4053755"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            community picked it up
          </a>{" "}
          (158 points). In 2012 I shipped a{" "}
          <a
            href="https://news.ycombinator.com/item?id=4533254"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            v2 with infinite scrolling, search, and a polished design
          </a>
          . Then, as side projects do, it eventually went offline — the domain
          lapsed, the dotCloud hosting shut down, and life moved on.
        </p>
      </section>

      {/* Why Now */}
      <section className="space-y-4">
        <h2 className="text-xl font-display font-bold tracking-tight">
          Why Rebuild Now?
        </h2>
        <p className="text-muted-foreground leading-relaxed">
          Show HN has changed dramatically. In 2011, you&apos;d see a handful of
          posts per day. Now there are 50–100+ daily, driven largely by the
          explosion of AI-powered tools, vibe-coded side projects, and a new
          wave of builders shipping faster than ever. The volume makes it harder
          to find the genuinely interesting stuff.
        </p>
        <p className="text-muted-foreground leading-relaxed">
          I thought: what if I brought HN Showcase back, but built for this
          era? Visual browsing, AI as a judge to surface the most
          interesting projects, and a daily digest so you never miss the good
          ones. This rebuild was largely built with AI coding
          assistants — felt appropriate for a tool that showcases AI-era
          projects.
        </p>
      </section>

      {/* What's Different */}
      <section className="space-y-4">
        <h2 className="text-xl font-display font-bold tracking-tight">
          What&apos;s New in v3
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <FeatureCard
            icon="📸"
            title="Live Screenshots"
            description="Every project gets a real screenshot captured via headless browser — no broken thumbnails."
          />
          <FeatureCard
            icon="🤖"
            title="AI Tier Ratings"
            description="AI classifies each project with a tier (Gem → Pass), playful vibe tags, and an editorial mini-review. The daily digest highlights top picks."
          />
          <FeatureCard
            icon="📰"
            title="Daily Digest"
            description="A curated summary of the best Show HN projects from the past 24 hours, updated automatically."
          />
          <FeatureCard
            icon="🔍"
            title="Full-Text Search"
            description="Search across titles, summaries, and tags to find exactly the project you're looking for."
          />
        </div>
      </section>

      {/* AI Scoring */}
      <section className="space-y-4">
        <h2 className="text-xl font-display font-bold tracking-tight">
          How AI Picks Work
        </h2>
        <p className="text-muted-foreground leading-relaxed">
          Every Show HN post gets judged by AI — it looks at the project&apos;s
          description, tech stack, and a screenshot of the landing page to
          classify each project into a tier and write a short editorial take.
        </p>
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Tiers</h3>
          <ul className="space-y-2 text-muted-foreground">
            <li className="flex gap-3">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-200"><span className="tracking-tighter">●●●●</span> Gem</span>
              <span>Exceptional, share-it-everywhere good.</span>
            </li>
            <li className="flex gap-3">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"><span className="tracking-tighter">●●●</span> Banger</span>
              <span>Genuinely impressive, want to try it.</span>
            </li>
            <li className="flex gap-3">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-sky-100 text-sky-800 dark:bg-sky-900/50 dark:text-sky-200"><span className="tracking-tighter">●●</span> Solid</span>
              <span>Good work, niche appeal.</span>
            </li>
            <li className="flex gap-3">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"><span className="tracking-tighter">●</span> Mid</span>
              <span>Nothing stands out.</span>
            </li>
            <li className="flex gap-3">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold bg-zinc-50 text-zinc-500 dark:bg-zinc-800/50 dark:text-zinc-400"><span className="tracking-tighter">○</span> Pass</span>
              <span>Generic or broken.</span>
            </li>
          </ul>
        </div>
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Vibe Tags</h3>
          <p className="text-muted-foreground leading-relaxed">
            Each project also gets 1–3 playful vibe tags that describe
            <em> what kind</em> of interesting it is — things like
            &quot;Rabbit Hole,&quot; &quot;Eye Candy,&quot; &quot;Wizardry,&quot;
            &quot;Dark Horse,&quot; or &quot;Solve My Problem.&quot;
          </p>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          Each card also gets a one-sentence hot take — what&apos;s actually
          interesting (or honestly, what isn&apos;t). No generic praise, just a
          quick read so you can decide if it&apos;s worth clicking.
        </p>
        <p className="text-muted-foreground leading-relaxed">
          Curious how well the AI agrees with the crowd?{" "}
          <a href="/divergence" className="text-primary hover:underline">AI vs HN</a>{" "}
          shows where the gap is widest — hidden gems HN missed and hyped posts our AI didn&apos;t buy.
        </p>
      </section>

      {/* Open Source */}
      <section className="space-y-4">
        <h2 className="text-xl font-display font-bold tracking-tight">Open Source</h2>
        <p className="text-muted-foreground leading-relaxed">
          HN Showcase is open source, as it always has been.
        </p>
        <a
          href="https://github.com/shiweis/showhn"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-sm font-medium hover:bg-accent transition-colors"
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
          </svg>
          View on GitHub
        </a>
      </section>

      {/* Credits */}
      <section className="space-y-4 pb-8">
        <h2 className="text-xl font-display font-bold tracking-tight">Credits</h2>
        <p className="text-muted-foreground leading-relaxed">
          Built by{" "}
          <a
            href="https://news.ycombinator.com/user?id=ssong"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            ssong
          </a>
          . v1 co-created with{" "}
          <a
            href="https://news.ycombinator.com/user?id=nnythm"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            nnythm
          </a>
          . Data via the{" "}
          <a
            href="https://hn.algolia.com/api"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            Algolia HN Search API
          </a>
          . Not affiliated with Y Combinator.
        </p>
      </section>
    </article>
  );
}

function FeatureCard({
  icon,
  title,
  description,
}: {
  icon: string;
  title: string;
  description: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-2 border-l-[3px] border-l-primary/40 hover:border-l-primary transition-colors">
      <div className="flex items-center gap-2">
        <span className="text-lg">{icon}</span>
        <h3 className="font-semibold text-[0.935rem]">{title}</h3>
      </div>
      <p className="text-sm text-muted-foreground leading-relaxed">{description}</p>
    </div>
  );
}
