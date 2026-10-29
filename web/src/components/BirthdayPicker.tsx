const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Day and month only, never the year. Empty means not given. */
export default function BirthdayPicker({ day, month, onChange, className = 'field' }: { day: string; month: string; onChange: (day: string, month: string) => void; className?: string }) {
  const max = month ? DAYS_IN[Number(month) - 1] : 31;
  return (
    <div className="grid grid-cols-[90px_1fr] gap-2 max-w-sm">
      <select value={day} onChange={(e) => onChange(e.target.value, month)} aria-label="Birthday: day" className={className}>
        <option value="">Day</option>
        {Array.from({ length: max }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
      </select>
      <select value={month} onChange={(e) => { const m = e.target.value; onChange(day && m && Number(day) > DAYS_IN[Number(m) - 1] ? '' : day, m); }} aria-label="Birthday: month" className={className}>
        <option value="">Month</option>
        {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
      </select>
    </div>
  );
}
