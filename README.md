# Work Hours & Salary

Track daily work hours and calculate monthly salary.

**Salary = monthly hours × (salary rate ÷ 26)**

## Web app (works on iPhone, Android and desktop)
Open `index.html` in a browser, or host it with GitHub Pages. Data is saved in the browser (localStorage).

- Type the day, clock in / clock out (or just the hours)
- Monthly hours box and salary are calculated automatically
- "Finish month" opens the next month; a new calendar month opens by itself

## Python desktop version
```
python work_hours_app.py
```
Uses tkinter. Data is saved in `work_hours_data.json`.
