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
    const whatsapp = page.getByRole("link", { name: "Contactar por WhatsApp" });
    await expect(whatsapp).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 1));
    await expect(whatsapp).toBeVisible();
    await expect(whatsapp).toHaveAttribute("href", "https://wa.me/5492616706710");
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
    const whatsapp = page.getByRole("link", { name: "Contactar por WhatsApp" });
    await expect(whatsapp).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, 1));
    await expect(whatsapp).toBeVisible();
    await expect(whatsapp).toHaveAttribute("href", "https://wa.me/5492616706710");
    await expect(page.getByRole("link", { name: /Solicitar cotización/ }).first()).toBeVisible();
    await expect(page.locator("#cotizar")).toBeVisible();

    await page.getByRole("button", { name: "Abrir menú" }).click();
    const mobileQuoteCta = page.locator("#mobile-nav").getByRole("link", { name: "Solicitar cotización" });
    await expect(mobileQuoteCta).toBeVisible();
    await mobileQuoteCta.click();
    await expect(page).toHaveURL(/#cotizar$/);
    await expect(page.locator("#cotizar")).toBeVisible();
    await expect(page.getByText("Solicitá tu cotización", { exact: true }).first()).toBeVisible();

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

test("homepage fits 320px without horizontal overflow and respects reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: /Solicitar cotización/ }).first()).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);

  const card = page.locator(".coverage-card-redesign").first();
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  const motion = await card.evaluate((element) => ({
    duration: getComputedStyle(element).transitionDuration,
    transform: getComputedStyle(element).transform
  }));
  expect(motion.duration.split(",").every((duration) => Number.parseFloat(duration) === 0)).toBe(true);
  expect(motion.transform).toBe("none");
});
