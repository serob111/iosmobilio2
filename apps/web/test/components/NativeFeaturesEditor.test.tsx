// @vitest-environment jsdom
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { DEFAULT_FEATURES, NATIVE_FEATURES } from "@mobilio/config";
import { NativeFeaturesEditor } from "@/components/editor/NativeFeaturesEditor";
import en from "../../messages/en.json";
import ru from "../../messages/ru.json";

function Fixture({ locale = "en" }: { locale?: "en" | "ru" }) {
  const [features, setFeatures] = useState(structuredClone(DEFAULT_FEATURES));
  return <NextIntlClientProvider locale={locale} messages={locale === "en" ? en : ru}>
    <NativeFeaturesEditor features={features} onChange={setFeatures} errors={{}} />
    <output data-testid="config">{JSON.stringify(features)}</output>
  </NextIntlClientProvider>;
}
describe("NativeFeaturesEditor", () => {
  it.each(["en", "ru"] as const)("renders the canonical catalog in %s with inactive soon cards", (locale) => {
    render(<Fixture locale={locale} />);
    expect(screen.getAllByRole("article")).toHaveLength(NATIVE_FEATURES.length);
    const disabled = screen.getAllByRole("checkbox").filter((input) => (input as HTMLInputElement).disabled);
    expect(disabled).toHaveLength(2);
    expect(screen.getAllByText("Starter").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Pro").length).toBeGreaterThan(0);
  });
  it("warns for social sign-in without Apple and clears the warning when Apple is added", async () => {
    const user = userEvent.setup(); render(<Fixture />);
    await user.click(screen.getByLabelText("Sign in with Google and Apple"));
    await user.click(screen.getByLabelText("Google"));
    expect(screen.getByRole("alert")).toHaveTextContent("4.8");
    await user.click(screen.getByLabelText("Apple"));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(JSON.parse(screen.getByTestId("config").textContent!).socialSignIn.providers).toEqual(["google", "apple"]);
  });
  it("limits quick actions to four, preserves edits when reordered and supports removal", async () => {
    const user = userEvent.setup(); render(<Fixture />);
    await user.click(screen.getByLabelText("Quick actions"));
    const card = within(screen.getByLabelText("Quick actions").closest("article")!);
    const add = card.getByRole("button", { name: "+ Add action (up to 4)" });
    await user.click(add); await user.type(card.getByLabelText("Title"), "First");
    await user.click(add); await user.type(card.getAllByLabelText("Title")[1]!, "Second");
    await user.click(card.getAllByRole("button", { name: "Move down" })[0]!);
    expect(card.getAllByLabelText("Title")[0]).toHaveValue("Second");
    await user.click(add); await user.click(add); expect(add).toBeDisabled();
    await user.click(card.getAllByRole("button", { name: "Remove" })[0]!);
    expect(add).toBeEnabled(); expect(card.getAllByLabelText("Title")).toHaveLength(3);
  });
  it("shows default permission copy and persists scanner placement and rating settings", async () => {
    const user = userEvent.setup(); render(<Fixture />);
    await user.click(screen.getByLabelText("Scanner"));
    await user.selectOptions(screen.getByLabelText("Show scanner as"), "tab");
    await user.type(screen.getByLabelText("Address template for non-URL codes"), "/search?q={{code}");
    expect(screen.getByLabelText("English")).toHaveValue(DEFAULT_FEATURES.scanner.usageText.en);
    await user.click(screen.getByLabelText("Rating prompt"));
    await user.clear(screen.getByLabelText("After this many launches"));
    await user.type(screen.getByLabelText("After this many launches"), "8");
    expect(JSON.parse(screen.getByTestId("config").textContent!).scanner).toMatchObject({ enabled: true, placement: "tab", codeUrlTemplate: "/search?q={code}" });
    expect(JSON.parse(screen.getByTestId("config").textContent!).ratingPrompt.afterLaunches).toBe(8);
  });
});
