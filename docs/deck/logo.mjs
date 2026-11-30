// The mark uses SVG filters, which PDF output rasterises at 1x; pre-render it sharp.
import { chromium } from "playwright";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 120, height: 120 }, deviceScaleFactor: 6 });
await p.goto("file:///work/kathabarta-glass-mark.svg");
await p.locator("svg").screenshot({ path: "/work/docs/deck/img/mark@6x.png", omitBackground: true });
await b.close();
