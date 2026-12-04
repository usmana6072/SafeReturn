import { expect, test } from "@playwright/test";

const steps = [
  ["Choose your QR", "Pick Lost or Emergency, and select your preferred size."],
  ["Place your order", "Review the total and complete your order."],
  ["Receive and activate", "Get your sticker and activate it from your account."],
  ["Choose what to share", "Decide which details visitors can see."],
  ["Connect through a scan", "Let finders view your public page."],
];

test("How It Works artwork and cards adapt across desktop, tablet and mobile", async ({ page }) => {
  for (const width of [1440, 900, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");

    const section = page.locator(".home-how");
    await expect(section.getByText("HOW IT WORKS", { exact: true })).toBeVisible();
    await expect(section.getByRole("heading", { level: 2 })).toHaveText("Simple from day one.");
    await expect(section.getByText("From your first sticker to the details you share, you're in control.", { exact: true })).toBeVisible();
    const cards = section.locator(".home-step-card");
    await expect(cards).toHaveCount(5);

    for (let index = 0; index < steps.length; index++) {
      await expect(cards.nth(index).getByRole("heading", { level: 3 })).toHaveText(steps[index][0]);
      await expect(cards.nth(index).locator("p")).toHaveText(steps[index][1]);
    }

    expect(await section.evaluate(element => ({
      scrolls: document.documentElement.scrollWidth > innerWidth,
      cardHeights: [...element.querySelectorAll<HTMLElement>(".home-step-card")].map(card => card.getBoundingClientRect().height),
      imageDetails: [...element.querySelectorAll<HTMLImageElement>(".home-step-art img")].map(image => ({
        url: new URL(image.getAttribute("src")!, location.href).searchParams.get("url"),
        width: image.getAttribute("width"),
        height: image.getAttribute("height"),
        fit: getComputedStyle(image).objectFit,
        position: getComputedStyle(image).objectPosition,
      })),
    }))).toMatchObject({
      scrolls: false,
      cardHeights: [expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number)],
      imageDetails: [
        { url: "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378586/step-1.jpg", width: "927", height: "1152", fit: "contain", position: "50% 50%" },
        { url: "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378586/step-2.jpg", width: "927", height: "1152", fit: "contain", position: "50% 50%" },
        { url: "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378586/step-3.jpg", width: "927", height: "1152", fit: "contain", position: "50% 50%" },
        { url: "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378585/step-4.jpg", width: "927", height: "1152", fit: "contain", position: "50% 50%" },
        { url: "https://res.cloudinary.com/wur4yjvt/image/upload/v1796378659/step-5.jpg", width: "927", height: "1152", fit: "contain", position: "50% 50%" },
      ],
    });

    const heights = await cards.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
    const tops = await cards.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().top));
    if (width >= 1051) expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
    if (width <= 499) expect(Math.max(...tops) - Math.min(...tops)).toBeGreaterThan(500);
    if (width === 900) {
      const centered = await cards.evaluateAll(elements => {
        const bounds = elements.slice(3).map(element => element.getBoundingClientRect());
        const sectionBounds = elements[0].closest(".home-how")!.getBoundingClientRect();
        return Math.abs((bounds[0].left + bounds[1].right) / 2 - (sectionBounds.left + sectionBounds.right) / 2);
      });
      expect(centered).toBeLessThanOrEqual(2);
    }
    await section.scrollIntoViewIfNeeded();
    await expect.poll(() => section.locator(".home-steps").getAttribute("data-revealed")).toBe("true");
  }
});

test("How It Works reveal stays visible with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const section = page.locator(".home-how");
  await section.scrollIntoViewIfNeeded();
  await expect(section.locator(".home-step-card")).toHaveCount(5);
  await expect(section.locator(".home-steps")).not.toHaveAttribute("data-reveal-ready", "true");
  await expect(section.locator(".home-step-card-content").first()).toBeVisible();
});
