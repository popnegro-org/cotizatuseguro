import { test, expect } from "@playwright/test";

const productSlugs = [
  "auto",
  "moto",
  "hogar",
  "consorcio",
  "bicicleta",
  "caucion-alquiler"
];

for (const slug of productSlugs) {
  for (const width of [1440, 390, 320]) {
    test(`other coverage cards render on /seguros/${slug} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/seguros/${slug}`);

      const cards = page.locator(".seo-coverage-card");
      await expect(cards).toHaveCount(5);
      await expect(page.getByRole("heading", { name: "Otras coberturas" })).toBeVisible();
      await expect(page.locator(".seo-coverage-card a")).toHaveCount(5);
      await expect(page.locator(".seo-coverage-image img")).toHaveCount(5);

      await page.locator(".seo-coverage-image img").evaluateAll((images) => {
        for (const image of Array.from(images)) {
          (image as HTMLImageElement).loading = "eager";
        }
      });
      await page.waitForFunction(
        () => Array.from(document.querySelectorAll(".seo-coverage-image img")).every(
          (element) => {
            const image = element as HTMLImageElement;
            return image.complete && image.naturalWidth > 0 && image.alt.trim().length > 0;
          }
        ),
        null,
        { timeout: 20000 }
      );

      const dimensions = await page.evaluate(() => ({
        viewport: window.innerWidth,
        document: document.documentElement.scrollWidth
      }));
      expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);
    });
  }
}
