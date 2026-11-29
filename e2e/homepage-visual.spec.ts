import { mkdir } from "node:fs/promises";
import { test, expect } from "@playwright/test";

test.describe("homepage visual QA", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("analytics-consent", "rejected");
    });
  });

  test("desktop layout renders six image-led insurance categories", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "Cotizá tu seguro con asesoramiento personalizado."
    );
    await expect(page.locator(".coverage-card-redesign")).toHaveCount(6);
    await expect(page.locator(".coverage-image img")).toHaveCount(6);
    await expect(page.locator(".floating-cta")).toContainText("Ir al formulario");
    await page.evaluate(() => {
      for (const image of Array.from(document.images)) image.loading = "eager";
    });
    await page.waitForFunction(
      () => Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
      null,
      { timeout: 20000 }
    );
    const coverageImages = await page.locator(".coverage-image img").evaluateAll((images) =>
      images.map((element) => {
        const image = element as HTMLImageElement;
        return { alt: image.alt, naturalWidth: image.naturalWidth };
      })
    );
    expect(coverageImages).toHaveLength(6);
    expect(coverageImages.every(({ alt, naturalWidth }) => alt.trim().length > 0 && naturalWidth > 0)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await mkdir("artifacts", { recursive: true });
    await page.screenshot({ path: "artifacts/homepage-desktop.png", fullPage: true });
  });

  test("mobile layout keeps the six categories and navigable quote CTA", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator(".coverage-card-redesign")).toHaveCount(6);
    await expect(page.locator(".coverage-image img")).toHaveCount(6);
    await expect(page.locator(".floating-cta")).toContainText("Ir al formulario");
    await page.evaluate(() => {
      for (const image of Array.from(document.images)) image.loading = "eager";
    });
    await page.waitForFunction(
      () => Array.from(document.images).every((image) => image.complete && image.naturalWidth > 0),
      null,
      { timeout: 20000 }
    );
    const coverageImages = await page.locator(".coverage-image img").evaluateAll((images) =>
      images.map((element) => {
        const image = element as HTMLImageElement;
        return { alt: image.alt, naturalWidth: image.naturalWidth };
      })
    );
    expect(coverageImages).toHaveLength(6);
    expect(coverageImages.every(({ alt, naturalWidth }) => alt.trim().length > 0 && naturalWidth > 0)).toBe(true);
    await page.evaluate(() => window.scrollTo(0, 0));
    await mkdir("artifacts", { recursive: true });
    await page.screenshot({ path: "artifacts/homepage-mobile.png", fullPage: true });
  });
});
