"""
ENGAGE – go-live test pack (guide Phase 17.1)

Runs every end-to-end test against the local server (backend on http://localhost:4000) and the database in backend/.env,
then shows the 10 go-live journeys with pass / fail.

    python3 tests/e2e/run_all.py            # everything (about 10 minutes)
    python3 tests/e2e/run_all.py phase11    # only tests whose name contains "phase11"

The tests CREATE TEST DATA (test.* users, cases, visits, stock). Run them on a test copy of the database, not on the live one
after go-live. phase15_sap_connected_manual.py needs a stand-in SAP server and is not run here.
"""
import os, re, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
ORDER = [
    'phase01_login_roles', 'phase03_case_opening', 'phase03_lists_master', 'phase04_engineer_visits', 'phase04_visit_extras',
    'phase05_approval_engine', 'phase05_second_visit', 'phase06_closure_claims', 'phase07_paid_repair', 'phase08_pm',
    'phase09_inventory', 'phase10_repair_centre', 'phase11_expenses', 'phase12_vendor_claims', 'phase13_messages',
    'phase14_reports', 'phase15_sap_link', 'sap_holding_tables', 'phase17_go_live',
]
JOURNEYS = [
    ('1', 'CM case → closed by online support', ['phase03_case_opening']),
    ('2', 'CM case → visit → completed → claim → Finance', ['phase04_engineer_visits', 'phase06_closure_claims']),
    ('3', 'CM case → incomplete → 2nd visit → completed', ['phase05_second_visit', 'phase05_approval_engine']),
    ('4', 'Exceptional case → SCH confirms → normal', ['phase03_case_opening', 'phase04_engineer_visits']),
    ('5', 'Paid repair → quote → PO → visit → invoiced', ['phase07_paid_repair']),
    ('6', 'PM case → visit → invoiced', ['phase08_pm']),
    ('7', 'Stock: request → transfer → use', ['phase09_inventory']),
    ('8', 'Faulty → NRC → repaired → back to store', ['phase10_repair_centre']),
    ('9', 'Expense for each role through its approval chain', ['phase11_expenses', 'phase05_approval_engine']),
    ('10', 'Vendor WCC → invoice', ['phase12_vendor_claims']),
]


def run(name, tmp):
    t = time.time()
    p = subprocess.run([sys.executable, '-I', os.path.join(HERE, name + '.py'), tmp], capture_output=True, text=True, timeout=900)
    out = p.stdout + p.stderr
    m = re.findall(r'(?:RESULT|PART1)\s*\[(\d+),\s*(\d+)\]', out)
    fails = [l for l in out.splitlines() if l.startswith('FAIL')]
    crashed = 'Traceback' in out or p.returncode != 0
    if m:
        passed, failed = int(m[-1][0]), int(m[-1][1])
    else:  # older walkthrough tests print steps, not counts
        passed, failed = (0, 0)
    ok = not crashed and failed == 0 and not fails
    return {'ok': ok, 'passed': passed, 'failed': failed or len(fails), 'crashed': crashed, 'secs': round(time.time() - t), 'fails': fails[:5],
            'tail': out.strip().splitlines()[-3:] if crashed else []}


def main():
    only = sys.argv[1] if len(sys.argv) > 1 else ''
    names = [n for n in ORDER if only in n]
    tmp = tempfile.mkdtemp(prefix='engage-e2e-')
    res = {}
    for n in names:
        r = res[n] = run(n, tmp)
        state = 'PASS' if r['ok'] else ('CRASH' if r['crashed'] else 'FAIL')
        counts = f"{r['passed']} passed, {r['failed']} failed" if r['passed'] or r['failed'] else 'walkthrough'
        print(f"{state:5}  {n:32} {counts:24} {r['secs']:>4}s", flush=True)
        for f in r['fails']:
            print('         ', f)
        for l in r['tail']:
            print('         ', l)
    if not only:
        print('\nGo-live journeys (guide 17.1)')
        for no, what, tests in JOURNEYS:
            good = all(res.get(t, {}).get('ok') for t in tests)
            print(f"  {'✓' if good else '✗'} {no:>2}. {what}   ({', '.join(tests)})")
    bad = [n for n, r in res.items() if not r['ok']]
    print(f"\n{len(res) - len(bad)} of {len(res)} test files passed" + (f" – check: {', '.join(bad)}" if bad else ''))
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
