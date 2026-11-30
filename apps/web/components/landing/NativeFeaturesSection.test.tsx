// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";
import { NativeFeaturesSection } from "./NativeFeaturesSection";

describe("NativeFeaturesSection", () => {
  it("renders the approved catalog and only two coming-soon badges", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <NativeFeaturesSection />
      </NextIntlClientProvider>,
    );

    expect(screen.getByRole("heading", { name: "Native features. One switch each." })).toBeVisible();
    expect(screen.getAllByRole("article")).toHaveLength(10);
    expect(screen.getAllByText("Soon")).toHaveLength(2);
    expect(screen.getByText("Campaigns, automations and abandoned-cart reminders.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "In-app purchases" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Ads" })).toBeVisible();
  });
});
