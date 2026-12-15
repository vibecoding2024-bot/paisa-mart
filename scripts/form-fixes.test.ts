import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
const read = (path: string) => readFileSync(new URL('../mobile/src/' + path, import.meta.url), 'utf8');

test('the date of birth picker uses inline year and month lists inside a single modal', () => {
  const source = read('components/BirthDatePicker.tsx');
  // A dropdown modal opened from inside the calendar modal was why the picker did not open on some devices.
  expect(source).not.toContain('ModalDropdown');
  expect(source.match(/<Modal\b/g)?.length).toBe(1);
  expect(source).toContain("accessibilityLabel={hint}");
  expect(source).toContain("'Choose year'");
  expect(source).toContain("'Choose month'");
});

test('successful submits show the exact requested message as a toast', () => {
  expect(read('lib/submission-feedback.ts')).toContain("'Details submitted successfully. We will contact you shortly.'");
  expect(read('lib/submission-feedback.ts')).toContain('toast.success(SUBMISSION_SUCCESS_MESSAGE)');
  const saved = read('components/ApplicationSaved.tsx');
  expect(saved).toContain('announceSubmissionSuccess()');
  expect(saved).toContain('{SUBMISSION_SUCCESS_MESSAGE}');
  for (const form of ['app/personal-loans-details.tsx', 'app/home-loans-details.tsx']) expect(read(form)).toContain('announceSubmissionSuccess();');
});

test('loan forms show an error summary by the Submit button and scroll to the first error', () => {
  for (const form of ['vehicle-loans-details', 'business-loans-details', 'personal-loans-details', 'home-loans-details']) {
    const source = read('app/' + form + '.tsx');
    expect(source).toContain('<FormErrorSummary errors={errors} />');
    expect(source).toMatch(/scrollToFirstError\((newErrors|e)\);/);
    expect(source).toContain('ref={scrollRef}');
    expect(source).toContain('<View ref={topRef} collapsable={false} />');
    // Every validated field has a scroll marker.
    for (const key of source.matchAll(/error=\{errors\.(\w+)\}/g)) expect(source).toContain(`fieldRef('${key[1]}')`);
  }
});

test('Vehicle Loan asks New or Used before the vehicle type', () => {
  const source = read('app/vehicle-loans-details.tsx');
  expect(source.indexOf('label="Vehicle Condition"')).toBeGreaterThan(-1);
  expect(source.indexOf('label="Vehicle Condition"')).toBeLessThan(source.indexOf('<VehicleDropdown'));
});

test('application clients without their own timer use the shared 30-second timeout', () => {
  for (const client of ['vehicle-loan-api', 'business-loan-api', 'life-insurance-api', 'service-application-api']) {
    const source = read('lib/' + client + '.ts');
    expect(source).toContain("from './request-timeout'");
    expect(source).toContain('fetchJsonWithTimeout(');
    expect(source).not.toMatch(/await fetch\(/);
  }
});
