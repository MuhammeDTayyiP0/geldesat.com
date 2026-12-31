// Run with node scripts/generate-social-card.mjs when the brand changes.
// Render the actual logo and bundled typefaces for the site's Open Graph metadata.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const mark = await readFile(path("../public/favicon.svg"), "utf8");
const logo = mark.slice(mark.indexOf("<path"), mark.indexOf("</svg>")).replaceAll("#0A2342", "#fff");
const card = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <rect width="1200" height="630" fill="#f5f7fb"/>
  <circle cx="1060" cy="315" r="395" fill="#e6edff"/>
  <circle cx="1060" cy="315" r="345" fill="#d5e2ff"/>
  <rect x="780" y="145" width="340" height="340" rx="82" fill="#164fd6"/>
  <g transform="translate(822 187) scale(4)">${logo}</g>
</svg>`);

async function label(text, size, top, weight = "Medium", color = "#0a2342") {
  const input = await sharp({
    text: {
      text: `<span foreground="${color}">${text}</span>`,
      font: `IBM Plex Sans ${weight} ${size}`,
      fontfile: path(`../../mobile-app/assets/fonts/IBMPlexSans-${weight}.ttf`),
      rgba: true,
    },
  })
    .png()
    .toBuffer();
  return { input, left: 80, top };
}

await sharp(card)
  .composite([
    await label("GeldeSat", 124, 148, "Bold"),
    await label("Emlak, vasıta ve ikinci el", 44, 299),
    await label("ilanları bir arada", 44, 357),
    await label("geldesat.com", 32, 462, "Bold", "#164fd6"),
  ])
  .png()
  .toFile(path("../public/geldesat-social.png"));
