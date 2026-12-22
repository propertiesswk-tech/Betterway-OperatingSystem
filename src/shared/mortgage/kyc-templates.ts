/**
 * Official Betterway Mortgage Broker L.L.C Borrower KYC & Application Forms
 * Derived directly from Salaried.docx and Self_Employed_(3).docx.
 * Uses [Field_Name] placeholder tokens compatible with LegalFormsStudioTab & Word/PDF/PNG/JPEG exporters.
 */

export interface BuiltinDocumentTemplate {
  id: string;
  code: string;
  title: string;
  category: string;
  status: 'Active';
  body_template: string;
}

export const BUILTIN_KYC_TEMPLATES: BuiltinDocumentTemplate[] = [
  {
    id: 'builtin-kyc-salaried',
    code: 'BW-KYC-SALARIED',
    title: 'Borrower Application & KYC Form — Salaried Applicant',
    category: 'Borrower KYC & Application',
    status: 'Active',
    body_template: `BETTERWAY MORTGAGES LLC — SALARIED BORROWER APPLICATION & KYC FORM

PERSONAL DETAILS
Applicant Full Name: [Applicant_Full_Name]
Marital Status: [Marital_Status]
Spouse Name & Mobile No: [Spouse_Name_And_Mobile]
Spouse Email ID: [Spouse_Email_ID]
Number of Dependents: [Number_Of_Dependents]
Qualification of the Applicant: [Applicant_Qualification]
Mobile No: [Applicant_Mobile_No]
Personal Email Address: [Personal_Email_Address]
Mother's Maiden Name: [Mothers_Maiden_Name]
UAE Residence Address with P.O. Box: [UAE_Residence_Address_PO_Box]
Current Residence (Owned or Rented): [Residence_Owned_Or_Rented]
How long you are in U.A.E.: [Years_In_UAE]
Length of stay at current address: [Length_Of_Stay_Current_Address]

PROFESSIONAL DETAILS (SALARIED)
Employer / Company Name: [Employer_Company_Name]
Designation / Title: [Job_Title]
Total number of years in occupation in UAE: [Years_In_Occupation_UAE]
Date of Joining in current organization: [Date_Of_Joining]
Official Email ID: [Official_Email_ID]
Office Tel No: [Office_Tel_No]
Office Address with P.O. Box: [Office_Address_PO_Box]
HR Email ID for employee verification (as per Salary Certificate): [HR_Verification_Email_ID]
Monthly Gross / Net Salary (AED): [Monthly_Salary_AED]

HOME COUNTRY DETAILS
Home Country Address: [Home_Country_Address]
Home Country Mobile No: [Home_Country_Mobile_No]

UAE TWO REFERENCES WITH MOBILE NOS
1. [UAE_Reference_1_Name_And_Mobile]
2. [UAE_Reference_2_Name_And_Mobile]

HOME COUNTRY TWO REFERENCES WITH MOBILE NOS
1. [Home_Reference_1_Name_And_Mobile]
2. [Home_Reference_2_Name_And_Mobile]

LIABILITIES (CBUAE DBR DISCLOSURE)
Details of Credit Cards with bank names and Limits:
[Credit_Cards_Banks_And_Limits]

Details of Personal Loan / Auto Loan / Mortgage:
[Existing_Loans_Personal_Auto_Mortgage]

DECLARATION
I confirm that all information provided above is true and complete for UAE mortgage pre-approval assessment by Betterway Mortgage Broker L.L.C and its panel of CBUAE-regulated banks.
Applicant Signature: ___________________________   Date: [Application_Date]`,
  },
  {
    id: 'builtin-kyc-self-employed',
    code: 'BW-KYC-SELF-EMPLOYED',
    title: 'Borrower Application & KYC Form — Self-Employed Applicant',
    category: 'Borrower KYC & Application',
    status: 'Active',
    body_template: `BETTERWAY MORTGAGES LLC — SELF-EMPLOYED BORROWER APPLICATION & KYC FORM

PERSONAL DETAILS
Applicant Full Name: [Applicant_Full_Name]
Marital Status: [Marital_Status]
Spouse Name & Mobile No: [Spouse_Name_And_Mobile]
Spouse Email ID: [Spouse_Email_ID]
Number of Dependents: [Number_Of_Dependents]
Qualification of the Applicant: [Applicant_Qualification]
Mobile No: [Applicant_Mobile_No]
Personal Email Address: [Personal_Email_Address]
Mother's Maiden Name: [Mothers_Maiden_Name]
UAE Residence Address: [UAE_Residence_Address]
Current Residence (Owned or Rented): [Residence_Owned_Or_Rented]
How long you are in U.A.E.: [Years_In_UAE]
Length of stay at current address: [Length_Of_Stay_Current_Address]

PROFESSIONAL & COMPANY DETAILS (SELF-EMPLOYED)
Company Name & Trade License No: [Company_Name_And_License_No]
Shareholding % & Position: [Shareholding_Pct_And_Position]
Total number of years in occupation / business in UAE: [Years_In_Business_UAE]
Official Email ID: [Official_Email_ID]
Office Tel No: [Office_Tel_No]
Office Address with P.O. Box: [Office_Address_PO_Box]
Number of employees in Company (Only for Self-Employed): [Number_Of_Employees]
Average Monthly Personal / Company Credits (AED): [Average_Monthly_Credits_AED]

HOME COUNTRY DETAILS
Home Country Address: [Home_Country_Address]
Home Country Mobile No: [Home_Country_Mobile_No]

UAE TWO REFERENCES WITH MOBILE NOS
1. [UAE_Reference_1_Name_And_Mobile]
2. [UAE_Reference_2_Name_And_Mobile]

HOME COUNTRY TWO REFERENCES WITH MOBILE NOS
1. [Home_Reference_1_Name_And_Mobile]
2. [Home_Reference_2_Name_And_Mobile]

LIABILITIES (CBUAE DBR DISCLOSURE)
Details of Credit Cards with bank names and Limits:
[Credit_Cards_Banks_And_Limits]

Details of Personal Loan / Auto Loan / Mortgage:
[Existing_Loans_Personal_Auto_Mortgage]

DECLARATION
I confirm that all personal, business, and liability information provided above is accurate for UAE mortgage assessment by Betterway Mortgage Broker L.L.C and its panel of CBUAE-regulated banks.
Applicant Signature: ___________________________   Date: [Application_Date]`,
  },
];
