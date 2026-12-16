// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import enMessages from "../../messages/en.json";
import { APPLE_DEVELOPER_PROGRAM_PRICE_USD, DONE_FOR_YOU_PUBLISHING_PRICE_USD, PLANS, PLAN_ORDER, planPriceForPeriod } from "@mobilio/config";

type MessageDict = Record<string, unknown>;

function lookup(dict: MessageDict, key: string): unknown {
  return key.split(".").reduce<unknown>((value, part) => {
    if (value && typeof value === "object") return (value as MessageDict)[part];
    return undefined;
  }, dict);
}

// Same approach as TryPage.test.tsx/ProjectEditor.test.tsx.
vi.mock("next-intl", () => ({
  useTranslations: (namespace: string) => {
    const dict = (enMessages as MessageDict)[namespace] as MessageDict;
    const t = (key: string, values?: Record<string, string | number>) => {
      const value = lookup(dict, key);
      if (typeof value !== "string") return key;
      return Object.entries(values ?? {}).reduce((text, [name, replacement]) => text.replace(`{${name}}`, String(replacement)), value);
    };
    t.has = (key: string) => typeof lookup(dict, key) === "string";
    return t;
  },
  useLocale: () => "en",
}));

vi.mock("@/i18n/navigation", () => ({
  Link: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
  usePathname: () => "/pricing",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  delete process.env.NEXT_PUBLIC_FOUNDING_OFFER;
});

describe("PricingPage", () => {
  it("renders every plan's real price from packages/config, not a placeholder", async () => {
    vi.resetModules();
    const { default: PricingPage, formatUsd } = await import("../../app/[locale]/pricing/page");
    render(<PricingPage />);

    for (const planId of PLAN_ORDER.filter((id) => id !== "testOnIphone")) {
      expect(screen.getAllByText(formatUsd(planPriceForPeriod(PLANS[planId], "monthly"), "en")).length).toBeGreaterThan(0);
    }
    expect(screen.queryByText(/\[.*\]/)).not.toBeInTheDocument();

    const configuredPrices = new Set([
      ...PLAN_ORDER.flatMap((planId) => Object.values(PLANS[planId].price).filter((value) => value !== null)),
      APPLE_DEVELOPER_PROGRAM_PRICE_USD,
      DONE_FOR_YOU_PUBLISHING_PRICE_USD,
    ].map((value) => formatUsd(value, "en")));
    const renderedPrices = document.body.textContent?.match(/\$\d+(?:,\d{3})*/g) ?? [];
    expect(renderedPrices.every((price) => configuredPrices.has(price))).toBe(true);
  });


  it("formats USD amounts with locale-specific grouping", async () => {
    const { formatUsd } = await import("../../app/[locale]/pricing/page");
    expect(formatUsd(1990, "en")).toBe("$1,990");
    expect(formatUsd(1990, "ru")).toBe("$1\u00a0990");
  });

  it("lets every plan CTA grow when localized copy wraps", async () => {
    vi.resetModules();
    const { default: PricingPage } = await import("../../app/[locale]/pricing/page");
    render(<PricingPage />);

    for (const planId of PLAN_ORDER.filter((id) => id !== "testOnIphone")) {
      const cta = screen.getAllByRole("link", { name: planId === "growth" || planId === "agency" ? enMessages.pricing.notify : enMessages.pricing[planId].cta }).find((link) => link.classList.contains("min-h-12"));
      expect(cta).toBeDefined();
      expect(cta).toHaveClass("min-h-12", "py-3", "text-center");
      expect(cta).not.toHaveClass("h-12");
    }
  });

  it("switches every recurring plan's price to its yearly figure", async () => {
    vi.resetModules();
    const { default: PricingPage, formatUsd } = await import("../../app/[locale]/pricing/page");
    render(<PricingPage />);

    await userEvent.click(screen.getByRole("radio", { name: "Yearly · save up to 43%" }));

    for (const planId of PLAN_ORDER.filter((id) => id !== "testOnIphone")) {
      expect(screen.getAllByText(formatUsd(planPriceForPeriod(PLANS[planId], "yearly"), "en")).length).toBeGreaterThan(0);
    }
    // The one-time plans don't change with the billing period toggle.
    expect(screen.getByText("$0")).toBeVisible();
    expect(screen.queryByText("$29")).not.toBeInTheDocument();
  });

  it("renders feature availability from the shared plan catalog", async () => {
    vi.resetModules();
    const { default: PricingPage } = await import("../../app/[locale]/pricing/page");
    render(<PricingPage />);

    expect(screen.getByText("In-app purchases")).toBeVisible();
    expect(screen.getByText("Ads with AdMob")).toBeVisible();
    expect(screen.getAllByText("Soon")).toHaveLength(9);
    expect(screen.queryByText(/goes toward your first payment/)).not.toBeInTheDocument();
    expect(screen.queryByText("Test on iPhone")).not.toBeInTheDocument();
    expect(screen.getByText("Test on your iPhone with TestFlight before you publish")).toBeVisible();
    for (const link of screen.getAllByRole("link", { name: "Notify me" })) expect(link).toHaveAttribute("href", "/roadmap#notify");
  });

  it("includes the approved Face ID and billing-period questions", async () => {
    vi.resetModules();
    const { default: PricingPage } = await import("../../app/[locale]/pricing/page");
    render(<PricingPage />);

    expect(screen.getByText("Do I need to change my website for Face ID sign-in?")).toBeVisible();
    expect(screen.getByText("Can I switch between monthly and yearly?")).toBeVisible();
  });

  it("hides the founding-customer banner by default", async () => {
    vi.resetModules();
    const { default: PricingPage } = await import("../../app/[locale]/pricing/page");
    render(<PricingPage />);
    expect(screen.queryByText("Founding customers:")).not.toBeInTheDocument();
  });

  it("shows the founding-customer banner, with no spots-left count, when the flag is on", async () => {
    process.env.NEXT_PUBLIC_FOUNDING_OFFER = "true";
    vi.resetModules();
    const { default: PricingPage } = await import("../../app/[locale]/pricing/page");
    render(<PricingPage />);

    expect(screen.getByText("Founding customers:")).toBeVisible();
    expect(screen.queryByText(/spots?/i)).not.toBeInTheDocument();
  });
});
