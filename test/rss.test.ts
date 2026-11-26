import { describe, expect, it } from "vitest";
import { detectWireOrigin, isNonNewsNoise, parseFeedXml } from "../src/sources/rss.ts";

describe("parseFeedXml & detectWireOrigin", () => {
  it("parses RSS 2.0 items and detects EFE wire attribution", () => {
    const sampleRss = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
        <channel>
          <item>
            <title><![CDATA[El IPC baja al 2,4% en noviembre]]></title>
            <link>https://example.es/ipc-noviembre</link>
            <description><![CDATA[<p>Madrid (EFE).- La inflación se modera cuatro décimas.</p>]]></description>
            <pubDate>Thu, 26 Nov 2026 09:05:00 GMT</pubDate>
            <media:content url="https://example.es/img/mercado.jpg" />
          </item>
        </channel>
      </rss>`;

    const items = parseFeedXml(sampleRss);
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toBe("El IPC baja al 2,4% en noviembre");
    expect(items[0]?.detectedOrigin).toBe("wire:efe");
    expect(items[0]?.imageUrl).toBe("https://example.es/img/mercado.jpg");
  });

  it("parses Atom entries cleanly", () => {
    const sampleAtom = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title>Aviso rojo por lluvias en Valencia</title>
          <link rel="alternate" href="https://www.aemet.es/avisos/valencia" />
          <updated>2026-11-26T18:40:00Z</updated>
          <summary>Precipitaciones acumuladas superiores a 180 mm en 12 horas.</summary>
        </entry>
      </feed>`;

    const items = parseFeedXml(sampleAtom);
    expect(items).toHaveLength(1);
    expect(items[0]?.url).toBe("https://www.aemet.es/avisos/valencia");
    expect(items[0]?.detectedOrigin).toBeNull();
  });

  it("detects Europa Press wire attribution", () => {
    expect(detectWireOrigin("MADRID, 26 (EUROPA PRESS) El Consejo aprueba...")).toBe(
      "wire:europa-press"
    );
  });

  it("filters out memes, polls and non-news noise deterministically", () => {
    expect(isNonNewsNoise("Los mejores memes del debate a cuatro")).toBe(true);
    expect(isNonNewsNoise("ENCUESTA | ¿Quién ha ganado el debate a cuatro?")).toBe(true);
    expect(isNonNewsNoise("El Congreso aprueba la reforma ferroviaria")).toBe(false);
  });
});
