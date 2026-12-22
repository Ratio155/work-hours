"""
Work Hours & Salary Calculator (Python / tkinter)

- You type the day number and the hours worked that day.
- The app adds up the monthly hours and shows them in a box.
- Salary = monthly hours x (salary rate / 26)
- When a month is finished (or a new calendar month starts), the next month opens automatically.
- Data is saved in work_hours_data.json next to this file.

Run:  python work_hours_app.py
"""
import calendar
import json
import os
import tkinter as tk
from datetime import date
from tkinter import messagebox, ttk

DATA_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "work_hours_data.json")
DIVISOR = 26


# ---------- helpers ----------
def parse_hours(text):
    """Accepts 8, 8.5, 8,5 or 8:30 and returns hours as a float."""
    text = text.strip().replace(",", ".")
    if not text:
        raise ValueError("empty")
    if ":" in text:
        h, m = text.split(":", 1)
        value = int(h) + int(m) / 60
    else:
        value = float(text)
    if value < 0 or value > 24:
        raise ValueError("range")
    return value


def fmt_hm(hours):
    total = round(hours * 60)
    return f"{total // 60}:{total % 60:02d}"


def month_key(year, month):
    return f"{year:04d}-{month:02d}"


def shift_month(year, month, step):
    index = year * 12 + (month - 1) + step
    return index // 12, index % 12 + 1


def monthly_salary(monthly_hours, rate):
    """Salary = monthly hours x (rate / 26)."""
    return monthly_hours * (rate / DIVISOR)


# ---------- app ----------
class App(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Work Hours & Salary")
        self.geometry("520x640")
        self.minsize(480, 600)

        self.data = {"rate": 0.0, "currency": "EGP", "months": {}}
        self.load()

        today = date.today()
        self.today_key = month_key(today.year, today.month)
        self.year, self.month = today.year, today.month

        self.build_ui()
        self.refresh()
        self.after(60_000, self.tick)

    # ----- storage -----
    def load(self):
        try:
            with open(DATA_FILE, "r", encoding="utf-8") as f:
                self.data.update(json.load(f))
        except (OSError, ValueError):
            pass

    def save(self):
        try:
            with open(DATA_FILE, "w", encoding="utf-8") as f:
                json.dump(self.data, f, ensure_ascii=False, indent=2)
        except OSError as e:
            messagebox.showerror("Save error", str(e))

    # ----- UI -----
    def build_ui(self):
        pad = {"padx": 10, "pady": 6}

        # month navigation
        nav = ttk.Frame(self)
        nav.pack(fill="x", **pad)
        ttk.Button(nav, text="◀", width=3, command=lambda: self.go(-1)).pack(side="left")
        self.month_label = ttk.Label(nav, font=("Segoe UI", 14, "bold"), anchor="center")
        self.month_label.pack(side="left", expand=True, fill="x")
        ttk.Button(nav, text="▶", width=3, command=lambda: self.go(1)).pack(side="right")

        # entry
        entry = ttk.LabelFrame(self, text="Add hours for a day")
        entry.pack(fill="x", **pad)
        ttk.Label(entry, text="Day").grid(row=0, column=0, padx=8, pady=(8, 0), sticky="w")
        ttk.Label(entry, text="Hours (8, 8.5 or 8:30)").grid(row=0, column=1, padx=8, pady=(8, 0), sticky="w")
        self.day_var = tk.StringVar()
        self.hours_var = tk.StringVar()
        self.day_spin = ttk.Spinbox(entry, from_=1, to=31, width=6, textvariable=self.day_var)
        self.day_spin.grid(row=1, column=0, padx=8, pady=8, sticky="w")
        hours_entry = ttk.Entry(entry, width=14, textvariable=self.hours_var)
        hours_entry.grid(row=1, column=1, padx=8, pady=8, sticky="w")
        hours_entry.bind("<Return>", lambda e: self.add_day())
        ttk.Button(entry, text="Add / Update", command=self.add_day).grid(row=1, column=2, padx=8, pady=8)

        # table
        table_frame = ttk.Frame(self)
        table_frame.pack(fill="both", expand=True, **pad)
        self.tree = ttk.Treeview(table_frame, columns=("day", "hours"), show="headings", height=10)
        self.tree.heading("day", text="Day")
        self.tree.heading("hours", text="Hours")
        self.tree.column("day", width=120, anchor="center")
        self.tree.column("hours", width=160, anchor="center")
        scroll = ttk.Scrollbar(table_frame, orient="vertical", command=self.tree.yview)
        self.tree.configure(yscrollcommand=scroll.set)
        self.tree.pack(side="left", fill="both", expand=True)
        scroll.pack(side="right", fill="y")
        self.tree.bind("<Delete>", lambda e: self.delete_selected())
        self.tree.bind("<Double-1>", self.edit_selected)

        ttk.Button(self, text="Delete selected day", command=self.delete_selected).pack(anchor="e", padx=10)

        # results
        res = ttk.LabelFrame(self, text="Monthly result")
        res.pack(fill="x", **pad)
        res.columnconfigure(1, weight=1)

        ttk.Label(res, text="Monthly hours").grid(row=0, column=0, padx=8, pady=6, sticky="w")
        self.total_var = tk.StringVar()
        ttk.Entry(res, textvariable=self.total_var, state="readonly", justify="center",
                  font=("Segoe UI", 12, "bold")).grid(row=0, column=1, padx=8, pady=6, sticky="ew")
        self.hm_label = ttk.Label(res, text="")
        self.hm_label.grid(row=0, column=2, padx=8)

        ttk.Label(res, text=f"Salary rate (÷ {DIVISOR})").grid(row=1, column=0, padx=8, pady=6, sticky="w")
        self.rate_var = tk.StringVar(value=str(self.data.get("rate") or ""))
        rate_entry = ttk.Entry(res, textvariable=self.rate_var, justify="center")
        rate_entry.grid(row=1, column=1, padx=8, pady=6, sticky="ew")
        self.rate_var.trace_add("write", lambda *a: self.on_rate_change())
        self.cur_var = tk.StringVar(value=self.data.get("currency", "EGP"))
        cur = ttk.Entry(res, textvariable=self.cur_var, width=6, justify="center")
        cur.grid(row=1, column=2, padx=8)
        self.cur_var.trace_add("write", lambda *a: self.on_rate_change())

        ttk.Label(res, text="Salary").grid(row=2, column=0, padx=8, pady=6, sticky="w")
        self.salary_var = tk.StringVar()
        ttk.Entry(res, textvariable=self.salary_var, state="readonly", justify="center",
                  font=("Segoe UI", 12, "bold")).grid(row=2, column=1, padx=8, pady=6, sticky="ew")

        self.formula_label = ttk.Label(res, foreground="#666")
        self.formula_label.grid(row=3, column=0, columnspan=3, padx=8, pady=(0, 8), sticky="w")

        ttk.Button(self, text="Finish month → open next month", command=self.finish_month).pack(fill="x", **pad)

    # ----- data access -----
    def key(self):
        return month_key(self.year, self.month)

    def month_data(self):
        return self.data["months"].setdefault(self.key(), {})

    def rate(self):
        try:
            return float(self.rate_var.get().strip().replace(",", "."))
        except ValueError:
            return 0.0

    # ----- actions -----
    def go(self, step):
        self.year, self.month = shift_month(self.year, self.month, step)
        self.refresh()

    def add_day(self):
        days_in_month = calendar.monthrange(self.year, self.month)[1]
        try:
            day = int(self.day_var.get())
            if not 1 <= day <= days_in_month:
                raise ValueError
        except ValueError:
            messagebox.showwarning("Day", f"Type a day between 1 and {days_in_month}.")
            return
        try:
            hours = parse_hours(self.hours_var.get())
        except ValueError:
            messagebox.showwarning("Hours", "Type the hours like 8, 8.5 or 8:30 (0 to 24).")
            return
        self.month_data()[str(day)] = hours
        self.save()
        self.hours_var.set("")
        self.refresh(next_day=min(day + 1, days_in_month))

    def edit_selected(self, _event=None):
        sel = self.tree.selection()
        if not sel:
            return
        day, hours = self.tree.item(sel[0], "values")
        self.day_var.set(day)
        self.hours_var.set(str(self.month_data().get(day, "")))

    def delete_selected(self):
        sel = self.tree.selection()
        if not sel:
            return
        for item in sel:
            day = self.tree.item(item, "values")[0]
            self.month_data().pop(str(day), None)
        self.save()
        self.refresh()

    def finish_month(self):
        name = f"{calendar.month_name[self.month]} {self.year}"
        if messagebox.askyesno("Finish month", f"Finish {name} and open the next month?"):
            self.go(1)

    def on_rate_change(self):
        self.data["rate"] = self.rate()
        self.data["currency"] = self.cur_var.get()
        self.save()
        self.update_results()

    def tick(self):
        """Every minute: if a new calendar month started, open it automatically."""
        today = date.today()
        now_key = month_key(today.year, today.month)
        if now_key != self.today_key:
            was_viewing_old = self.key() == self.today_key
            self.today_key = now_key
            if was_viewing_old:
                self.year, self.month = today.year, today.month
                self.refresh()
        self.after(60_000, self.tick)

    # ----- display -----
    def refresh(self, next_day=None):
        self.month_label.config(text=f"{calendar.month_name[self.month]} {self.year}")
        days_in_month = calendar.monthrange(self.year, self.month)[1]
        self.day_spin.config(to=days_in_month)

        if next_day is not None:
            self.day_var.set(str(next_day))
        elif self.key() == self.today_key:
            self.day_var.set(str(date.today().day))
        else:
            self.day_var.set("1")

        self.tree.delete(*self.tree.get_children())
        for day in sorted(self.month_data(), key=int):
            self.tree.insert("", "end", values=(day, f"{self.month_data()[day]:g}  ({fmt_hm(self.month_data()[day])})"))
        self.update_results()

    def update_results(self):
        total = sum(self.month_data().values())
        rate = self.rate()
        salary = monthly_salary(total, rate)
        cur = self.cur_var.get()
        self.total_var.set(f"{total:.2f}")
        self.hm_label.config(text=f"= {fmt_hm(total)} h")
        self.salary_var.set(f"{salary:,.2f} {cur}")
        self.formula_label.config(text=f"Salary = {total:.2f} h × ({rate:g} ÷ {DIVISOR})")


if __name__ == "__main__":
    App().mainloop()
