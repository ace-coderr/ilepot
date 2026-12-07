import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useBills } from '../app/bills';
import { Card, Reveal } from '../app/motion';
import { DateField, NairaField, NumberField } from '../components/fields';
import { Notice } from '../components/chart-kit';
import { IconArrow, IconCheck } from '../components/Icons';
import { escalatedTarget } from '../engine';
import { contributionDates, newId, todayIso, validateBill } from '../lib/bill';
import { formatDate, formatNgn } from '../lib/format';

export default function BillPage() {
  const { bill, saveBill, clearBill, storageOk } = useBills();
  const today = todayIso();
  const [label, setLabel] = useState(bill?.label ?? '');
  const [amount, setAmount] = useState<number | null>(bill?.amountNgn ?? null);
  const [dueDate, setDueDate] = useState(bill?.dueDate ?? '');
  const [escalationPct, setEscalationPct] = useState<number | null>(bill ? Math.round(bill.escalation * 1000) / 10 : 0);
  const [touched, setTouched] = useState(false);
  const [saved, setSaved] = useState<'idle' | 'ok' | 'failed'>('idle');

  const v = validateBill(
    { label, amountNgn: amount, dueDate, escalation: escalationPct === null ? null : escalationPct / 100 },
    today,
  );
  const show = (k: keyof typeof v.errors) => (touched ? v.errors[k] : undefined);
  const target = v.ok && amount !== null && escalationPct !== null ? escalatedTarget(amount, v.months, escalationPct / 100) : null;
  const schedule = useMemo(() => (v.ok ? contributionDates(today, v.months) : []), [v.ok, v.months, today]);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!v.ok || amount === null || escalationPct === null) {
      setSaved('idle');
      return;
    }
    const ok = saveBill({
      id: bill?.id ?? newId(),
      label: label.trim().slice(0, 80),
      amountNgn: amount,
      dueDate,
      escalation: escalationPct / 100,
      createdAt: bill?.createdAt ?? new Date().toISOString(),
    });
    setSaved(ok ? 'ok' : 'failed');
  };

  return (
    <div className="page container">
      <header className="page-head">
        <span className="kicker">Step 1 · Bill</span>
        <h1 className="h1">What do you need to pay, and when?</h1>
        <p className="lede">
          Enter one naira bill with a fixed due date. It is saved in this browser only; nothing is sent anywhere.
        </p>
      </header>

      <div className="grid-2" style={{ alignItems: 'start' }}>
        <Reveal>
          <Card as="section" className="card-pad" aria-labelledby="bill-form-title">
            <h2 id="bill-form-title" className="h3" style={{ marginTop: 0 }}>
              Your bill
            </h2>
            <form className="stack" onSubmit={onSubmit} noValidate>
              <div className="field">
                <label className="label" htmlFor="bill-label">
                  Name <span className="faint">(optional)</span>
                </label>
                <input
                  id="bill-label"
                  className="input"
                  maxLength={80}
                  placeholder="Rent, school fees…"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                />
              </div>
              <NairaField label="Amount" value={amount} onChange={setAmount} error={show('amount')} hint="Type 1,200,000, 1.2m or 250k." />
              <DateField label="Due date" value={dueDate} onChange={setDueDate} min={today} error={show('dueDate')} hint="The date the money must be ready." />
              <NumberField
                label="Yearly increase"
                suffix="% a year"
                value={escalationPct}
                onChange={setEscalationPct}
                min={0}
                max={100}
                step={1}
                error={show('escalation')}
                hint="If the bill rises each year (rent reviews, fee hikes), it is compounded to the due date."
              />
              <div className="row">
                <button type="submit" className="btn btn-primary">
                  Save bill
                </button>
                {bill && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      clearBill();
                      setLabel('');
                      setAmount(null);
                      setDueDate('');
                      setEscalationPct(0);
                      setTouched(false);
                      setSaved('idle');
                    }}
                  >
                    Clear saved bill
                  </button>
                )}
              </div>
              <div aria-live="polite">
                {saved === 'ok' && (
                  <Notice icon={<IconCheck size={18} />}>
                    Saved in this browser. <Link to="/history">Test it in the History Lab</Link> or{' '}
                    <Link to="/plan">find a monthly plan</Link>.
                  </Notice>
                )}
                {(saved === 'failed' || !storageOk) && (
                  <Notice kind="warn">
                    This browser would not store the bill (private mode or storage turned off). It works for this visit only.
                  </Notice>
                )}
              </div>
            </form>
          </Card>
        </Reveal>

        <Reveal delay={0.08}>
          <Card as="section" className="card-pad stack" aria-labelledby="bill-summary-title">
            <div className="card-title">
              <h2 id="bill-summary-title" className="h3" style={{ margin: 0 }}>
                Summary
              </h2>
              <span className="tag">{v.ok ? 'valid' : 'incomplete'}</span>
            </div>
            {v.ok && amount !== null && target !== null ? (
              <>
                <dl className="kv">
                  <dt>Bill today</dt>
                  <dd>{formatNgn(amount)}</dd>
                  <dt>Due</dt>
                  <dd>{formatDate(dueDate)}</dd>
                  <dt>Monthly contributions</dt>
                  <dd>{v.months}</dd>
                  <dt>Target on the due date</dt>
                  <dd>{formatNgn(target)}</dd>
                  <dt>Even split</dt>
                  <dd>{formatNgn(Math.ceil(target / v.months))}/mo</dd>
                </dl>
                <p className="small muted" style={{ margin: 0 }}>
                  Contributions run monthly from today ({formatDate(schedule[0]!)}) to {formatDate(schedule.at(-1)!)}. The last one
                  lands at least a day before the due date.
                </p>
                <Link to="/plan" className="btn btn-sm" style={{ alignSelf: 'start' }}>
                  Find the monthly amount <IconArrow size={16} />
                </Link>
              </>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                Fill in the amount and a due date at least a month away. The summary updates as you type.
              </p>
            )}
          </Card>
        </Reveal>
      </div>
    </div>
  );
}
