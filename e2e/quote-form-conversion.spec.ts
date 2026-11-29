import { expect, test } from "@playwright/test";

test.describe("quote form conversion UX", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("analytics-consent", "rejected");
    });
    await page.goto("/");
  });

  test("shows field-level errors for the first risk step", async ({ page }) => {
    const form = page.locator(".quote-card-embedded");
    await form.getByRole("button", { name: /Continuar con mis datos/ }).click();

    await expect(form.locator(".field-error")).toHaveCount(3);
    await expect(page.locator("#auto-make")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#err-auto-make")).toBeVisible();
    await expect(page.locator("#auto-model")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#auto-year")).toHaveAttribute("aria-invalid", "true");

    await page.locator("#auto-make").fill("Toyota");
    await expect(page.locator("#auto-make")).toHaveAttribute("aria-invalid", "false");
    await expect(page.locator("#err-auto-make")).toHaveCount(0);
  });

  test("clarifies the home size requirement and validates numeric values", async ({ page }) => {
    const form = page.locator(".quote-card-embedded");
    await form.locator("#product").selectOption("hogar");
    await expect(form.getByText("Completá metros aproximados o cantidad de ambientes. Con uno de los dos alcanza.")).toBeVisible();

    await form.locator("#hogar-occupancy").selectOption("propia");
    await form.getByRole("button", { name: /Continuar con mis datos/ }).click();
    await expect(page.locator("#err-hogar-homeSqm")).toContainText("Completá al menos uno de los dos datos.");
    await expect(page.locator("#hogar-homeSqm")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#hogar-rooms")).toHaveAttribute("aria-invalid", "true");

    await page.locator("#hogar-rooms").fill("0");
    await page.locator("#hogar-occupancy").focus();
    await form.getByRole("button", { name: /Continuar con mis datos/ }).click();
    await expect(page.locator("#err-hogar-rooms")).toContainText("Indicá entre 1 y 30 ambientes.");

    await page.locator("#hogar-rooms").fill("3");
    await form.getByRole("button", { name: /Continuar con mis datos/ }).click();
    await expect(form.getByRole("heading", { name: "¿Cómo te contactamos?" })).toBeVisible();
  });

  test("uses clear step labels and does not promise WhatsApp before submission", async ({ page }) => {
    const form = page.locator(".quote-card-embedded");
    await page.locator("#auto-make").fill("Toyota");
    await page.locator("#auto-model").fill("Corolla");
    await page.locator("#auto-year").fill("2022");
    await form.getByRole("button", { name: /Continuar con mis datos/ }).click();

    await expect(form.getByText("El asesor revisará tu solicitud y te contactará para continuar.")).toBeVisible();
    await expect(form.getByRole("button", { name: "Enviar solicitud" })).toBeVisible();
    await expect(form.getByText("Te abro WhatsApp con el resumen de tu solicitud.")).toHaveCount(0);
  });

  test("keeps the embedded form usable at 320px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 780 });
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
    }));
    expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport);

    const input = page.locator("#auto-make");
    await expect(input).toBeVisible();
    await expect(input).toHaveCSS("font-size", "16px");
    await expect(page.locator(".quote-card-embedded")).toBeVisible();
  });
});
