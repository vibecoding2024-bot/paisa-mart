import type { BusinessLoanData } from './business-loan-store';
import { submitDurableApplication } from './service-submission';
import { ServiceSubmissionError } from './service-application-api';
import { API_BASE } from './api-base';
import { fetchJsonWithTimeout } from './request-timeout';

const BACKEND_URL = API_BASE;

type BusinessLoanLeadPayload = BusinessLoanData & {
  phoneNumber: string;
};

function normalizePhone(phoneNumber: string): string {
  return phoneNumber.replace(/\D/g, '').slice(-10);
}

export async function submitBusinessLoanLead(payload: BusinessLoanLeadPayload) {
  const input = {
      phoneNumber: normalizePhone(payload.phoneNumber),
      fullName: payload.full_name,
      mobileNumber: payload.mobile_number,
      cibil: payload.cibil,
      dateOfBirth: payload.date_of_birth,
      city: payload.city,
      state: payload.state,
      monthlyIncome: payload.monthly_income,
      existingEmi: payload.existing_emi,
      businessType: payload.business_type,
      loanAmountRequired: payload.loan_amount_required,
      loanPurpose: payload.loan_purpose,
      loanPurposeOtherText: payload.loan_purpose_other_text,
      source: 'business-loans-details',
    };
  return submitDurableApplication('business-loans', input, async key => {
  const { response, body } = await fetchJsonWithTimeout(`${BACKEND_URL.replace(/\/$/, '')}/api/business-loans/leads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    body: JSON.stringify(input),
  });

  if (!response.ok || body?.success !== true || typeof body.data?.id !== 'string' || !body.data.id) {
    throw new ServiceSubmissionError(body?.message || 'Could not submit business loan details', response.status);
  }

  return body.data;
  });
}
