function buildAdminSeating(guests) {
  const seatsByTable = Array.from({ length: 3 }, () => new Map());
  for (const guest of guests) {
    const table = seatsByTable[guest.table_number - 1];
    if (!table || !Number.isInteger(guest.seat_number) || guest.seat_number < 1 || guest.active === false) continue;
    const names = table.get(guest.seat_number) || [];
    names.push(guest.name);
    table.set(guest.seat_number, names);
  }

  return ["Table One", "Table Two", "Table Three"].map((name, index) => {
    const seats = seatsByTable[index];
    const sideCount = index === 1 ? 12 : 6;
    const side = first => Array.from({ length: sideCount }, (_, i) => seats.get(first + i) || []);
    const endSeat = sideCount * 2 + 1;
    return {
      name,
      left: side(1),
      right: side(sideCount + 1),
      end: index === 0 || (index === 2 && seats.has(endSeat)) ? seats.get(endSeat) || [] : null
    };
  });
}

function buildAdminSeatingWorkbook(ExcelJS, layout) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet("Seating Chart", {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1 }
  });
  sheet.columns = [24, 13, 24, 4, 24, 13, 24, 4, 24, 13, 24].map(width => ({ width }));
  sheet.mergeCells("A1:K1");
  sheet.getCell("A1").value = "Wedding Seating Chart";
  sheet.getCell("A1").font = { name: "Georgia", size: 22, bold: true };
  sheet.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
  sheet.getRow(1).height = 38;
  sheet.getRow(2).height = 9;

  function writeSeat(cell, names) {
    cell.value = names.join("\n");
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.font = { bold: true, color: { argb: "FF28382D" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFEFA" } };
    const edge = { style: "thin", color: { argb: "FFDDD5C4" } };
    cell.border = { top: edge, bottom: edge, left: edge, right: edge };
    cell.worksheet.getRow(cell.row).height = Math.max(cell.worksheet.getRow(cell.row).height || 29, names.length * 24);
  }

  layout.forEach((table, index) => {
    const left = 1 + index * 4;
    const middle = left + 1;
    const right = left + 2;
    const last = table.left.length + 2;
    sheet.mergeCells(3, middle, last, middle);
    const label = sheet.getCell(3, middle);
    label.value = table.name;
    label.font = { name: "Georgia", size: 14, bold: true };
    label.alignment = { horizontal: "center", vertical: "middle", textRotation: 90 };
    label.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDCCCA9" } };
    table.left.forEach((names, i) => writeSeat(sheet.getCell(i + 3, left), names));
    table.right.forEach((names, i) => writeSeat(sheet.getCell(i + 3, right), names));
    if (table.end) {
      sheet.mergeCells(last + 1, left, last + 1, right);
      writeSeat(sheet.getCell(last + 1, left), table.end);
    }
  });

  sheet.mergeCells("A16:B16");
  sheet.getCell("A16").value = "Entrance";
  sheet.getCell("A16").font = { bold: true };
  sheet.pageSetup.printArea = "A1:K16";
  return book;
}

const adminSeating = (() => {
  const plan = document.getElementById("adminSeatingPlan");
  const status = document.getElementById("adminSeatingStatus");
  const prepare = document.getElementById("adminPrepareSeatingExcel");
  const save = document.getElementById("adminSaveSeatingExcel");
  const exportStatus = document.getElementById("adminSeatingExportStatus");
  let layout = null;
  let savedUrl = null;
  let excelReady;

  function dropDownload() {
    if (savedUrl) URL.revokeObjectURL(savedUrl);
    savedUrl = null;
    save.removeAttribute("href");
    save.classList.add("hidden");
    exportStatus.textContent = "";
  }

  function clear() {
    layout = null;
    plan.replaceChildren();
    status.textContent = "";
    prepare.disabled = true;
    dropDownload();
  }

  function addSeat(table, names, column, row) {
    const seat = document.createElement("p");
    seat.className = "admin-seat-name";
    seat.style.gridColumn = column;
    seat.style.gridRow = row;
    seat.textContent = names.length ? names.join("\n") : "Unassigned";
    seat.classList.toggle("is-unassigned", !names.length);
    table.append(seat);
  }

  function update(guests) {
    const nextLayout = buildAdminSeating(guests);
    if (JSON.stringify(nextLayout) === JSON.stringify(layout)) return;
    layout = nextLayout;
    dropDownload();

    const floor = document.createElement("div");
    floor.className = "admin-seating-floor";
    let hasNames = false;
    for (const group of layout) {
      const table = document.createElement("div");
      table.className = "admin-seating-table";
      const title = document.createElement("h3");
      title.textContent = group.name;
      title.style.gridRow = `1 / span ${group.left.length}`;
      table.append(title);
      group.left.forEach((names, i) => addSeat(table, names, "1", String(i + 1)));
      group.right.forEach((names, i) => addSeat(table, names, "3", String(i + 1)));
      if (group.end) addSeat(table, group.end, "1 / -1", String(group.left.length + 1));
      hasNames ||= [...group.left, ...group.right, group.end].some(names => names?.length);
      floor.append(table);
    }
    const entrance = document.createElement("span");
    entrance.className = "admin-seating-entrance";
    entrance.textContent = "Entrance";
    floor.append(entrance);
    plan.replaceChildren(floor);
    status.textContent = hasNames ? "" : "No saved seat assignments yet.";
    prepare.disabled = !hasNames;
  }

  function loadExcel() {
    if (!excelReady) {
      excelReady = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js";
        script.integrity = "sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz";
        script.crossOrigin = "anonymous";
        script.onload = () => resolve(window.ExcelJS);
        script.onerror = () => {
          script.remove();
          excelReady = undefined;
          reject(new Error("Could not load the Excel exporter."));
        };
        document.head.append(script);
      });
    }
    return excelReady;
  }

  prepare.addEventListener("click", async () => {
    const snapshot = layout;
    prepare.disabled = true;
    exportStatus.textContent = "Preparing Excel…";
    try {
      const excel = await loadExcel();
      if (snapshot !== layout) return;
      const bytes = await buildAdminSeatingWorkbook(excel, snapshot).xlsx.writeBuffer();
      if (snapshot !== layout) return;
      dropDownload();
      savedUrl = URL.createObjectURL(new Blob([bytes], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      }));
      save.href = savedUrl;
      save.classList.remove("hidden");
      exportStatus.textContent = "Excel file ready.";
    } catch {
      if (snapshot === layout) exportStatus.textContent = "Could not prepare Excel. Please try again.";
    } finally {
      if (snapshot === layout) prepare.disabled = false;
    }
  });

  return { update, clear };
})();
