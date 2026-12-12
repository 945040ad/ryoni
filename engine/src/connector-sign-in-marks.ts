import ryoni from "../../desktop/src/assets/ryoni.svg";
import airtable from "../../desktop/src/assets/connectors/airtable.svg";
import atlassian from "../../desktop/src/assets/connectors/atlassian.svg";
import calendar from "../../desktop/src/assets/connectors/calendar.svg";
import clickup from "../../desktop/src/assets/connectors/clickup.svg";
import cloudflare from "../../desktop/src/assets/connectors/cloudflare.svg";
import context7 from "../../desktop/src/assets/connectors/context7.svg";
import datadog from "../../desktop/src/assets/connectors/datadog.svg";
import docs from "../../desktop/src/assets/connectors/docs.svg";
import drive from "../../desktop/src/assets/connectors/drive.svg";
import gitlab from "../../desktop/src/assets/connectors/gitlab.svg";
import gmail from "../../desktop/src/assets/connectors/gmail.svg";
import granola from "../../desktop/src/assets/connectors/granola.svg";
import intercom from "../../desktop/src/assets/connectors/intercom.svg";
import neon from "../../desktop/src/assets/connectors/neon.svg";
import netlify from "../../desktop/src/assets/connectors/netlify.svg";
import notion from "../../desktop/src/assets/connectors/notion.svg";
import posthog from "../../desktop/src/assets/connectors/posthog.svg";
import sentry from "../../desktop/src/assets/connectors/sentry.svg";
import sheets from "../../desktop/src/assets/connectors/sheets.svg";
import stripe from "../../desktop/src/assets/connectors/stripe.svg";
import supabase from "../../desktop/src/assets/connectors/supabase.svg";
import todoist from "../../desktop/src/assets/connectors/todoist.svg";
import vercel from "../../desktop/src/assets/connectors/vercel.svg";
import zapier from "../../desktop/src/assets/connectors/zapier.svg";

const assets = new Map(Object.entries({ airtable, atlassian, calendar, clickup, cloudflare, context7, datadog, docs, drive, gitlab, gmail,
  granola, intercom, neon, netlify, notion, posthog, sentry, sheets, stripe, supabase, todoist, vercel, zapier }));
const dark = new Set(["sentry", "vercel", "intercom", "neon", "supabase"]);

function svgUrl(source: string) { return `data:image/svg+xml;base64,${Buffer.from(source).toString("base64")}`; }

export const ryoniMark = svgUrl(ryoni);

export function connectorMark(app?: string) {
  const asset = app && assets.get(app);
  if (!asset || !app) return;
  return { url: svgUrl(asset), tone: dark.has(app) ? "dark" : "light" };
}
