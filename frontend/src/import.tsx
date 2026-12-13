import { useState } from "react";
import { show, Modal, toast, api } from "./ui";
import { useQueryClient } from "@tanstack/react-query";
import { scale, qty, type Row } from "../../packages/business";
export function ImportProducts({ products }: { products: Row[] }) {
  const [list, setList] = useState<Row[]>([]),
    [busy, working] = useState(false),
    [progress, update] = useState("");
  const client = useQueryClient();
  async function parse(file: File) {
    setList([]);
    try {
      if (file.size > 2000000) throw Error("File must be under 2 MB");
      const Excel = (await import("exceljs")).default,
        book = new Excel.Workbook();
      if (file.name.toLowerCase().endsWith(".csv")) {
        const text = await file.text(),
          sheet = book.addWorksheet("Products");
        for (const row of text
          .replace(/^\uFEFF/, "")
          .split(/\r?\n/)
          .filter(Boolean)) {
          if (row.includes('"'))
            throw Error(
              "Use XLSX for quoted fields or commas in product names",
            );
          sheet.addRow(row.split(","));
        }
      } else await book.xlsx.load(await file.arrayBuffer());
      const sheet = book.worksheets[0],
        headers = (sheet.getRow(1).values as string[])
          .slice(1)
          .map((k) => String(k).trim().toLowerCase());
      const seen = new Set(products.flatMap((p) => [p.barcode, p.sku]));
      const rows: Row[] = [];
      sheet.eachRow((r, i) => {
        if (i === 1) return;
        const item: Row = { kind: "Product" };
        headers.forEach((k, j) => {
          if (
            [
              "name",
              "sku",
              "barcode",
              "category",
              "brand",
              "unit",
              "cost",
              "price",
              "stock",
              "low",
              "minimum",
              "wholesale",
              "supplier",
            ].includes(k)
          )
            item[k] = r.getCell(j + 1).text.trim();
        });
        if (
          !item.name ||
          !item.price ||
          !item.sku ||
          seen.has(item.sku) ||
          (item.barcode && seen.has(item.barcode))
        )
          throw Error(
            "Missing name, price or SKU, or duplicate code at row " + i,
          );
        seen.add(item.sku);
        if (item.barcode) seen.add(item.barcode);
        if (scale(item.price) < scale(item.minimum))
          throw Error("Price below minimum on row " + i);
        scale(item.cost);
        qty(item.stock);
        qty(item.low);
        rows.push(item);
      });
      if (!rows.length || rows.length > 500)
        throw Error("Choose 1–500 products");
      setList(rows);
      update("");
    } catch (e) {
      update(String(e));
    }
  }
  async function upload() {
    working(true);
    let done = 0;
    try {
      for (const row of list) {
        await api("post", row, crypto.randomUUID());
        update("Saved " + ++done + " of " + list.length);
      }
      toast("Imported " + done + " products");
      show();
    } catch (e) {
      update(
        done +
          " saved. Import stopped. Check products before retrying. " +
          String(e),
      );
      setList([]);
    } finally {
      await client.invalidateQueries();
      working(false);
    }
  }
  return (
    <Modal title="Import products">
      <p>
        Use an XLSX file or simple CSV. Include name, sku and price. Optional
        columns include barcode, category, unit, cost, stock and low. Each row
        saves separately.
      </p>
      <input
        type="file"
        accept=".xlsx,.csv"
        disabled={busy}
        onChange={(e) => e.target.files?.[0] && parse(e.target.files[0])}
      />
      <p>{progress}</p>
      {list.length > 0 && (
        <button className="primary" disabled={busy} onClick={upload}>
          Import {list.length} products
        </button>
      )}
    </Modal>
  );
}
