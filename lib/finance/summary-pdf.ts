/** Current month summary as a phone-friendly PDF in the chosen language. */

import fs from "node:fs";
import path from "node:path";
import PDFDocument from "pdfkit";
import type { Language } from "./translations";
import { word } from "./words";
import { money, signedMoney, tripProfitPaise } from "./amount";
import type { MonthSummaryData } from "./summary-month";

const FONT_FILES: Record<Language, string> = {
  en: "NotoSans.ttf",
  hi: "NotoSansDevanagari.ttf",
  gu: "NotoSansGujarati.ttf",
};

function fontPath(lang: Language): string {
  return path.join(process.cwd(), "lib", "finance", "fonts", FONT_FILES[lang]);
}

export function summaryPdf(
  data: MonthSummaryData,
  lang: Language,
  orgName: string,
): Promise<Buffer> {
  const w = (key: string) => word(key, lang);
  // A5 with large type stays readable on a phone without zooming.
  const doc = new PDFDocument({
    size: "A5",
    margins: { top: 28, bottom: 34, left: 26, right: 26 },
    bufferPages: true,
    // No built-in PDF font: every page uses the bundled Noto font below.
    font: null as unknown as string,
    info: {
      Title: `${w("nav_summary")} - ${data.monthLabel}`,
      Author: "HISAAB",
    },
  });

  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const fontFile = fontPath(lang);
  if (!fs.existsSync(fontFile)) {
    doc.end();
    return Promise.reject(new Error(`PDF font missing: ${fontFile}`));
  }
  doc.registerFont("body", fontFile);

  const left = doc.page.margins.left;
  const width = () => doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;

  const ensure = (height: number) => {
    if (doc.y + height > bottom()) doc.addPage();
  };

  const writeLine = (
    text: string,
    size: number,
    color: string,
    gap = 0,
    align: "left" | "right" | "center" = "left",
  ) => {
    doc.font("body").fontSize(size).fillColor(color);
    const lineWidth = width();
    const h = doc.heightOfString(text, { width: lineWidth, align });
    ensure(h);
    const y = doc.y;
    doc.text(text, left, y, { width: lineWidth, align });
    doc.x = left;
    doc.y = y + h + gap;
  };

  const summaryRow = (label: string, value: string, valueColor: string, valueSize = 15) => {
    const labelWidth = width() * 0.62;
    const valueWidth = width() - labelWidth - 10;
    doc.font("body").fontSize(12.5);
    const labelHeight = doc.heightOfString(label, { width: labelWidth });
    doc.fontSize(valueSize);
    const valueHeight = doc.heightOfString(value, { width: valueWidth, align: "right" });
    const h = Math.max(labelHeight, valueHeight, 19);
    ensure(h + 16);
    const y = doc.y;
    doc.font("body").fontSize(12.5).fillColor("#475569").text(label, left, y, { width: labelWidth });
    doc.fontSize(valueSize).fillColor(valueColor).text(value, left + labelWidth + 10, y, {
      width: valueWidth,
      align: "right",
    });
    doc.x = left;
    doc.y = y + h + 8;
    doc.moveTo(left, doc.y).lineTo(left + width(), doc.y).lineWidth(0.5).strokeColor("#E2E8F0").stroke();
    doc.y += 8;
  };

  // Header
  doc.font("body").fontSize(10).fillColor("#64748B").text("HISAAB", left, doc.y, { width: width() });
  doc.moveDown(0.3);
  writeLine(w("nav_summary"), 22, "#0F172A", 4);
  writeLine(orgName, 13, "#334155", 2);
  writeLine(data.monthLabel, 11.5, "#64748B", 12);
  doc.moveTo(left, doc.y).lineTo(left + width(), doc.y).lineWidth(1).strokeColor("#CBD5E1").stroke();
  doc.y += 14;

  // Month numbers
  summaryRow(w("money_in_month"), `₹${money(data.moneyInPaise)}`, "#0F172A");
  summaryRow(w("money_out_month"), `₹${money(data.moneyOutPaise)}`, "#0F172A");
  summaryRow(w("to_receive"), `₹${money(data.receivablePaise)}`, "#047857");
  summaryRow(w("to_pay"), `₹${money(data.payablePaise)}`, "#B91C1C");
  summaryRow(w("net_position"), signedMoney(data.netPaise), data.netPaise < 0 ? "#B91C1C" : "#0F172A", 16);
  summaryRow(w("diesel_this_month"), `₹${money(data.dieselPaise)}`, "#0F172A");

  // Trip list
  doc.moveDown(0.5);
  writeLine(w("summary_trips"), 16, "#0F172A", 8);

  if (data.trips.length === 0) {
    writeLine(w("summary_no_trips"), 12, "#64748B", 6);
  } else {
    for (const trip of data.trips) {
      if (doc.y + 135 > bottom()) doc.addPage();
      const profit = tripProfitPaise(trip);
      const statusLabel = w(`st_${trip.status}`);
      writeLine(`${trip.referenceNumber}  ·  ${trip.shipmentDate}  ·  ${statusLabel}`, 14, "#0F172A", 4);

      writeLine(
        `${w("col_dealer")}: ${trip.dealerName}   ·   ${w("col_truck_owner")}: ${trip.truckOwnerName}`,
        12,
        "#334155",
        2,
      );
      const truckLine = `${w("col_truck_number")}: ${trip.truckRegistration}${
        trip.goodsDescription ? `   ·   ${w("col_goods")}: ${trip.goodsDescription}` : ""
      }`;
      writeLine(truckLine, 12, "#334155", 2);
      if (trip.loadingLocation || trip.deliveryLocation) {
        writeLine(
          `${w("col_from")}: ${trip.loadingLocation ?? "—"}   ·   ${w("col_to")}: ${trip.deliveryLocation ?? "—"}`,
          12,
          "#334155",
          4,
        );
      }

      writeLine(
        [
          `${w("col_dealer_freight")}: ₹${money(trip.dealerFreightPaise)}`,
          `${w("col_owner_freight")}: ₹${money(trip.truckOwnerFreightPaise)}`,
          `${w("diesel_word")}: ${trip.dieselPaise == null ? "—" : `₹${money(trip.dieselPaise)}`}`,
        ].join("   ·   "),
        12.5,
        "#0F172A",
        3,
      );
      if (profit != null) {
        writeLine(
          `${w("trip_profit")}: ${signedMoney(profit)}`,
          14.5,
          profit < 0 ? "#B91C1C" : "#047857",
          6,
        );
      } else {
        doc.moveDown(0.2);
      }

      ensure(14);
      doc.moveTo(left, doc.y).lineTo(left + width(), doc.y).lineWidth(0.5).strokeColor("#E2E8F0").stroke();
      doc.y += 12;
    }
  }

  doc.end();
  return done;
}
