import { jsPDF } from "jspdf";

export type LiveBillPdfItem = {
  description: string;
  amount: number | string;
};

export type LiveBillPdfData = {
  id: string;
  bill_number: string;
  school_name: string;
  student_name: string;
  admission_number: string | null;
  class_name: string;
  term_name: string;
  academic_year_name: string;
  due_on: string | null;
  tuition: number | string;
  credit: number | string;
  arrears: number | string;
  total_due: number | string;
  amount_paid: number | string;
  balance: number | string;
  items: LiveBillPdfItem[];
};

function amount(value: number | string) {
  return `GHS ${Number(value).toFixed(2)}`;
}

function safeFilename(value: string) {
  return value
    .trim()
    .replace(/[^a-z0-9-]+/gi, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

function addBillPage(doc: jsPDF, bill: LiveBillPdfData) {
  const ink: [number, number, number] = [34, 48, 40];
  const muted: [number, number, number] = [97, 110, 101];
  const green: [number, number, number] = [31, 92, 59];
  const pale: [number, number, number] = [237, 245, 239];

  doc.setFillColor(...green);
  doc.rect(0, 0, 210, 38, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(doc.splitTextToSize(bill.school_name, 135), 16, 16);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text("SCHOOL FEE BILL", 16, 29);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(bill.bill_number, 194, 17, { align: "right" });

  doc.setTextColor(...green);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("TERM BILL", 16, 53);
  doc.setTextColor(...ink);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);

  const details: Array<[string, string]> = [
    ["Student", bill.student_name],
    ["Admission number", bill.admission_number ?? "Not assigned"],
    ["Class", bill.class_name],
    ["Term", `${bill.term_name} - ${bill.academic_year_name}`],
    [
      "Due date",
      bill.due_on
        ? new Date(`${bill.due_on}T00:00:00`).toLocaleDateString("en-GB")
        : "As advised by school",
    ],
  ];
  let y = 66;
  for (const [label, value] of details) {
    doc.setTextColor(...muted);
    doc.text(label, 16, y);
    doc.setTextColor(...ink);
    doc.text(doc.splitTextToSize(value, 118), 57, y);
    y += 9;
  }

  doc.setFillColor(...pale);
  doc.roundedRect(16, 115, 178, 10, 1.5, 1.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...green);
  doc.text("CHARGE", 20, 122);
  doc.text("AMOUNT", 190, 122, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...ink);
  const items =
    bill.items.length > 0 ? bill.items : [{ description: "Term charges", amount: bill.tuition }];
  const visibleItems = items.slice(0, 8);
  let itemY = 134;
  for (const item of visibleItems) {
    const descriptionLines = doc.splitTextToSize(item.description, 130).slice(0, 2);
    doc.text(descriptionLines, 20, itemY);
    doc.text(amount(item.amount), 190, itemY, { align: "right" });
    itemY += Math.max(8, descriptionLines.length * 4);
  }
  if (items.length > visibleItems.length) {
    const additionalTotal = items
      .slice(visibleItems.length)
      .reduce((sum, item) => sum + Number(item.amount), 0);
    doc.text(`Additional charges (${items.length - visibleItems.length} items)`, 20, itemY);
    doc.text(amount(additionalTotal), 190, itemY, { align: "right" });
  }
  doc.setDrawColor(220, 227, 222);
  doc.line(16, 204, 194, 204);

  const totals: Array<[string, number | string, boolean?]> = [
    ["Term charges", bill.tuition],
    ["Prior unpaid balance", bill.arrears],
    ["Credit applied", `-${amount(bill.credit)}`],
    ["Total due", bill.total_due, true],
    ["Verified payments received", bill.amount_paid],
    ["Outstanding balance", bill.balance, true],
  ];
  let totalY = 215;
  for (const [label, value, emphasized] of totals) {
    doc.setFont("helvetica", emphasized ? "bold" : "normal");
    doc.setFontSize(emphasized ? 10 : 9);
    doc.setTextColor(...(emphasized ? green : muted));
    doc.text(label, 20, totalY);
    doc.setTextColor(...ink);
    doc.text(
      typeof value === "string" && value.startsWith("-") ? value : amount(value),
      190,
      totalY,
      { align: "right" },
    );
    totalY += 8;
  }

  doc.setDrawColor(120, 133, 124);
  doc.line(20, 270, 85, 270);
  doc.line(125, 270, 190, 270);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...muted);
  doc.text("Finance officer", 20, 276);
  doc.text("School administrator", 125, 276);
}

export function downloadLiveBillsPdf(bills: LiveBillPdfData[]) {
  if (bills.length === 0) throw new Error("There are no live bills to print");

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  bills.forEach((bill, index) => {
    if (index > 0) doc.addPage();
    addBillPage(doc, bill);
  });

  const filename =
    bills.length === 1
      ? `${safeFilename(bills[0]!.bill_number)}-bill.pdf`
      : `${safeFilename(`${bills[0]!.term_name}-${bills[0]!.academic_year_name}`)}-bills.pdf`;
  doc.save(filename);
}
