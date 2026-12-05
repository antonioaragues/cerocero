import { describe, expect, it } from "vitest";
import { originForArticleUrl, originLabel, parseAggregatorFeed } from "../src/sources/aggregators.ts";
import { extractionUserPrompt, isWireReproduction } from "../src/pipeline/extract.ts";

const hnrss = `<rss version="2.0"><channel><title>Hacker News: Front Page</title>
<item><title><![CDATA[Apple releases a new framework for on-device models]]></title><description><![CDATA[
<p>Article URL: <a href="https://www.theverge.com/2026/12/5/apple-framework">https://www.theverge.com/2026/12/5/apple-framework</a></p>
<p>Comments URL: <a href="https://news.ycombinator.com/item?id=1">https://news.ycombinator.com/item?id=1</a></p>
<p>Points: 135</p>]]></description><pubDate>Sat, 05 Dec 2026 20:43:01 +0000</pubDate><link>https://www.theverge.com/2026/12/5/apple-framework</link></item>
<item><title><![CDATA[Ask HN: What are you working on?]]></title><link>https://news.ycombinator.com/item?id=2</link><pubDate>Sat, 05 Dec 2026 20:00:00 +0000</pubDate></item>
<item><title><![CDATA[DKIM was introduced at an unlucky time]]></title><link>https://dreamstation.systems/personal/dkimdebian.html</link><pubDate>Sat, 05 Dec 2026 19:12:56 +0000</pubDate></item>
</channel></rss>`;

const techmeme = `<?xml version="1.0"?><rss version="2.0"><channel><title>Techmeme</title>
<item>
  <title>Lawyers see Jensen Huang&apos;s testimonies as a boon for investor lawsuits (Bloomberg)</title>
  <link>https://www.techmeme.com/261205/p13#a261205p13</link>
  <description><![CDATA[<A HREF="https://www.bloomberg.com/news/articles/2026-12-05/lawyers-suing-nvidia"><IMG SRC="http://www.techmeme.com/261205/i13.jpg"></A>
<P><A HREF="https://www.techmeme.com/261205/p13#a261205p13" TITLE="Techmeme permalink"><IMG SRC="http://www.techmeme.com/img/pml.png"></A> <A HREF="https://www.bloomberg.com/">Bloomberg</A>:<BR>
<SPAN><B><A HREF="https://www.bloomberg.com/news/articles/2026-12-05/lawyers-suing-nvidia">Lawyers see Jensen Huang's testimonies as a boon for investor lawsuits</A></B></SPAN>&nbsp; &mdash;&nbsp; As Jensen Huang was grilled by senators on Thursday over chip smuggling to China &hellip; </P>]]></description>
  <pubDate>Sat, 05 Dec 2026 14:55:01 -0500</pubDate>
</item>
</channel></rss>`;

describe("aggregator feeds", () => {
  it("Hacker News: keeps the article link and the title only; skips posts without an article and catalog outlets", () => {
    // The Verge article comes in through The Verge's own feed, as first-hand reporting
    const items = parseAggregatorFeed("hackernews", hnrss);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      url: "https://dreamstation.systems/personal/dkimdebian.html",
      title: "DKIM was introduced at an unlucky time",
      content: "DKIM was introduced at an unlucky time",
      detectedOrigin: "via:dreamstation.systems",
      publishedAt: "2026-12-05T19:12:56.000Z",
    });
    expect(items[0]?.imageUrl).toBeUndefined();
  });

  it("Techmeme: links to the original article and keeps its opening lines, without the outlet in the title", () => {
    const [item] = parseAggregatorFeed("techmeme", techmeme);
    expect(item).toMatchObject({
      url: "https://www.bloomberg.com/news/articles/2026-12-05/lawyers-suing-nvidia",
      title: "Lawyers see Jensen Huang's testimonies as a boon for investor lawsuits",
      summary: "As Jensen Huang was grilled by senators on Thursday over chip smuggling to China",
      detectedOrigin: "via:bloomberg.com",
    });
    expect(item?.imageUrl).toBeUndefined();
  });

  it("maps the linked outlet to the catalog so it never counts as independent from it", () => {
    expect(originForArticleUrl("https://www.theguardian.com/technology/2026/dec/05/x")).toBe("source:theguardian");
    expect(originForArticleUrl("https://feeds.bbci.co.uk/x")).toBe("via:feeds.bbci.co.uk");
    expect(originLabel("source:theverge")).toBe("The Verge");
    expect(originLabel("via:bloomberg.com")).toBe("bloomberg.com");
  });

  it("an aggregator item is a reproduction (level C) and the prompt says so", () => {
    expect(isWireReproduction("techmeme", "via:bloomberg.com")).toBe(true);
    const prompt = extractionUserPrompt(
      "Demandas a Nvidia",
      { source_name: "Techmeme", source_kind: "medio", default_level: "C", detected_origin: "via:bloomberg.com", url: "https://www.bloomberg.com/x" },
      "Texto"
    );
    expect(prompt).toContain("agregador que reproduce un artículo de bloomberg.com");
    expect(prompt).not.toContain("teletipo");
  });
});
