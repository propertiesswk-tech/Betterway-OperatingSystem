/**
 * The guide of the demo account: what to try, as whom, and where it is in the OS and in both phone apps.
 * `{case.hero}` in a link is the number that record has in the demo (see src/server/demo/fill*.ts).
 * tests/demo-account.ts makes sure that every page of the side menu has a scenario, that the person may open it,
 * and that every link leads to a page that exists.
 */
import { SIDEBAR_CATALOG } from './sidebar-catalog'

export interface DemoScenario {
  id: string
  /** The page of the side menu this belongs to, or `phone` for what only the phone apps do. */
  desk: string
  /** Who to be: the staff number of a person of the demo. */
  seat: string
  title: string
  story: string
  steps: string[]
  web?: string
  os?: string
  inside?: string
}

export interface DemoArea {
  id: string
  title: string
  desks: { id: string; label: string; about: string }[]
}

export const PHONE_AREA = 'phone'

export const DEMO_AREAS: DemoArea[] = [
  ...SIDEBAR_CATALOG.map(f => ({ id: f.id as string, title: f.title, desks: f.items.map(i => ({ id: i.id, label: i.label, about: i.description })) })),
  { id: PHONE_AREA, title: 'Only on the phone', desks: [{ id: PHONE_AREA, label: 'Phone apps', about: 'What the camera, the GPS and the phone itself add.' }] },
]

const OWNER = 'BW-001'
const OWNER_2 = 'BW-002'
const ADMIN = 'BW-000'
const MANAGER = 'BW-003'
const OPS = 'BW-004'
const HR = 'BW-005'
const MARKETING = 'BW-006'
const ADVISOR = 'BW-007'
const ADVISOR_2 = 'BW-008'

type Links = { web?: string; os?: string; inside?: string }
type Entry = [seat: string, title: string, story: string, steps: string[], links: Links]

const BOOK: Record<string, Entry[]> = {
  // ------------------------------------------------------------------ My Day
  'sb-pin-owner': [
    [OWNER, 'Start the day as an Owner', 'It is morning. Requests wait for a decision, one person is late and one is on leave.',
      ['Read the requests under “Decisions”: a payout, a deletion, a company seal.', 'Look at the staff card: who is in, who is late, who is on leave.', 'Press a figure to open the list behind it.'],
      { web: '/owner', os: '/', inside: '/' }],
  ],
  'sb-pin-home': [
    [ADVISOR, 'What an advisor sees first', 'Yousef has calls to make today, one late task and an announcement from the Owners.',
      ['Read the announcement and react to it.', 'Open a follow-up that is due today.', 'Look at the notes: one is only his, one is for everybody.'],
      { web: '/home', os: '/', inside: '/' }],
  ],
  'sb-pin-check-in': [
    [ADVISOR_2, 'Start the day outside the office', 'Grace has not checked in today. She goes to a bank first.',
      ['Take the photo with the hand sign the page asks for.', 'Choose “Outside the office”, the reason and the building.', 'It says that it waits. Now become Daniel or an Owner and approve it.'],
      { web: '/check-in', os: '/check-in' }],
    [ADVISOR, 'What does not work', 'Yousef is in already. Try to trick the check-in.',
      ['Check out, then try to check in without a photo.', 'Scan an old picture of the reception code: it has expired.', 'An invented location is refused and the managers get a message.'],
      { web: '/check-in', os: '/check-in' }],
  ],
  'sb-mw-advisor-desk': [
    [ADVISOR, 'Work through today’s calls', 'The desk puts clients, bank follow-ups and valuations of one advisor on one page.',
      ['Start with the client whose call is late.', 'Save what was said and the next date. The line moves to that day.', 'Add a new line for a bank login or an NOC.'],
      { web: '/advisor-desk', os: '/advisor-desk', inside: '/desk' }],
  ],
  'sb-pin-my-work': [
    [ADVISOR, 'Finish a task that is due today', 'The manager asked for a bank comparison. It is due today.',
      ['Open the task and read the follow-ups below it.', 'Write what is done so far, or press Done.', 'The person who gave the task gets a message.'],
      { web: '/my-work', os: '/task/{task.today}' }],
    [ADVISOR_2, 'Take over from a colleague', 'Yousef is away tomorrow and wrote a handover note for Grace.',
      ['Read the handover note.', 'Press “Got it” so Yousef knows it was read.'],
      { web: '/my-work', os: '/tasks' }],
  ],
  'sb-pin-daily-work': [
    [ADVISOR, 'Write the day and plan tomorrow', 'Calls, finished tasks and papers of today are in the list already, with their details.',
      ['Press a number to see only that work.', 'Write 10 calls in one line, with the result. The plan of 20 calls fills by itself.', 'Record the plan items that are done.', 'For one that is not done, choose the reason.', 'Write tomorrow’s plan and close the day.'],
      { web: '/daily-work', os: '/day-log' }],
    [ADVISOR_2, 'A day that was not closed', 'Grace has plan items of last week without a result. Her manager sees the same list.',
      ['Look at the older days.', 'Give each open item a result.'],
      { web: '/daily-work', os: '/day-plan' }],
  ],
  'sb-pin-my-team': [
    [MANAGER, 'Ask why work is waiting', 'Six leads of Grace have not been called for a week. The page says so by itself.',
      ['Open “Follow-up”. Grace is at the top.', 'Open her name to see the six leads.', 'Send a question. She gets it on her phone and answers there.'],
      { web: '/my-team', os: '/my-team', inside: '/' }],
    [ADVISOR_2, 'Answer a question from the manager', 'Daniel asked Grace about her open leads.',
      ['Read the question and the list below it.', 'Write the answer. Daniel sees it at once.'],
      { web: '/my-team?question={question.open}', os: '/staff-question/{question.open}' }],
    [OWNER, 'Read a report about a colleague', 'Daniel wrote two reports to the Owners: one good, one with a concern.',
      ['Open the report with the concern.', 'Read what the system counted next to what the manager wrote.', 'Decide: talk, help, or a written notice.'],
      { web: '/my-team?report={staffreport.open}', os: '/staff-reports/{staffreport.open}' }],
    [ADMIN, 'Build a team', 'Besides the sales team there is a team for one campaign: an advisor and the marketing lead, led by Daniel.',
      ['Look at the teams and who leads them.', 'Add a person to one, or move somebody.', 'The leader sees that person’s attendance, plan and work at once.'],
      { web: '/my-team?tab=teams', os: '/team-builder' }],
  ],
  'sb-pin-my-expenses': [
    [ADVISOR, 'Get a taxi paid back', 'Yousef paid a taxi to a client himself. The claim waits for approval.',
      ['Look at the state of the claim.', 'Send a new one: amount, reason, photo of the receipt.', 'As Priya or an Owner, approve it. Yousef gets a message.'],
      { web: '/my-expenses', os: '/expenses' }],
  ],

  // ------------------------------------------------------------------ Leads & cases
  'sb-mw-pipeline': [
    [OPS, 'All cases, step by step', 'Fifteen cases: one in every step from the first call to client care, and the ones that went wrong.',
      ['Move through the twelve steps. Every column has a case.', 'Open Elena Rossi in “Pre-approval”. She is the full example.', 'Look at what is missing before she can go to the next step.'],
      { web: '/pipeline', os: '/pipeline' }],
    [ADVISOR, 'Follow one client from start to end', 'Elena Rossi buys an apartment for AED 2.8 million. The bank said yes to AED 2,240,000.',
      ['Read the case from top to bottom: numbers, papers, bank, messages.', 'Every paper is a real sample file you can open.', 'Move the case one step on and see what the page asks for.'],
      { web: '/e/mortgage_cases/{case.hero}', os: '/case/{case.hero}' }],
    [ADVISOR_2, 'A bank says no', 'The first bank declined Tom Becker because of his income. A second bank accepts it.',
      ['Read the reason of the first bank.', 'See that the same papers were sent to the second one.', 'The client keeps the same BW-REF number.'],
      { web: '/coordinator?case={login.declined}', os: '/case-file/{login.declined}' }],
  ],
  'sb-mw-case-groups': [
    [OPS, 'Several people, one case', 'Advisor, operations and the office work on Elena’s case together.',
      ['Read the updates. They show who does what by which day.', 'Give somebody the next step with a date.', 'Mark a step as done.'],
      { web: '/case-groups?group={group.hero}', os: '/case-group/{group.hero}' }],
    [ADVISOR, 'Two days before a transfer', 'Nadia Khoury’s villa changes owner the day after tomorrow. One cheque is not ready.',
      ['Find the open point in the group.', 'Write an update. Everybody in the group gets a message.'],
      { web: '/case-groups?group={group.transfer}', os: '/case-group/{group.transfer}' }],
  ],
  'sb-crm-cold-calling': [
    [ADVISOR, 'Call a list of visitors', 'Twelve people from a property seminar are on Yousef’s sheet. Six are called.',
      ['Open the next number and press Call.', 'Choose what happened: no answer, call back, interested, do not call again.', 'For a call back, choose the day and hour. The app reminds you.'],
      { web: '/cold-calling', os: '/call-sheet', inside: '/calls' }],
    [ADVISOR, 'Turn a call into a client', 'One person on the sheet wants to know how much can be borrowed.',
      ['Open the person marked “Interested”.', 'Press “Make a lead”. Name, number and notes move over.', 'The new lead gets its BW-REF number.'],
      { web: '/cold-calling', os: '/call-sheet/{coldcall.interested}' }],
  ],
  'sb-crm-calling-lists': [
    [ADMIN, 'Upload a sheet of numbers', 'The list “Property seminar, visitors” was uploaded and shared out. One line had no number.',
      ['Look at the rows that were refused and why.', 'Open the results: who called whom, and with what outcome.', 'Give the six free numbers to somebody.'],
      { web: '/calling-lists', os: '/call-sheet' }],
  ],
  'sb-crm-ledger': [
    [ADVISOR, 'A new lead from the website', 'Marcus Lindqvist asked for a call. Yousef rang twice and nobody answered.',
      ['Open the lead. What he typed on the website is filled in.', 'Send the WhatsApp text for “no answer”.', 'Save the next call for this evening.'],
      { web: '/e/leads/{lead.new}', os: '/enquiry/{lead.new}' }],
    [MANAGER, 'Give out leads nobody has', 'Three leads have no owner yet.',
      ['Filter by “Nobody”.', 'Choose Yousef for two and Grace for one.', 'Both get a message on the phone.'],
      { web: '/crm', os: '/leads' }],
    [OWNER, 'Protect a client’s name and number', 'A private client may be called by Yousef, but he must not see who it is.',
      ['Open the protected list.', 'See that the client is shared without name and number.', 'Be Yousef: he can call through the app, and the number stays hidden.'],
      { web: '/crm-vault', os: '/lead/{vault}', inside: '/lead/{vault}' }],
    [ADVISOR_2, 'A lead that was lost', 'Julia Costa bought with a plan from the developer.',
      ['Open the lead and read why.', 'See how “Lost” leads count in the reports.'],
      { web: '/e/leads/{lead.lost}', os: '/enquiry/{lead.lost}' }],
  ],
  'sb-crm-enquiries': [
    [MARKETING, 'An enquiry waits too long', 'Hassan Malik wrote on the website and has waited more than an hour. The rule is one hour.',
      ['Open the one marked as late.', 'Read what he asked. His lead was made by itself.', 'Answer him, or give him to an advisor.'],
      { web: '/enquiries?open={enquiry.waiting}', os: '/enquiries/{enquiry.waiting}' }],
    [ADVISOR, 'Answer a chat of the website', 'Sophie Laurent asks if a rate is also for people who live abroad.',
      ['Read the note your colleague left. Only staff can see it.', 'Write the answer. It appears in her chat window.'],
      { web: '/enquiries?open={enquiry.chat}', os: '/enquiries/{enquiry.chat}' }],
    [MANAGER, 'An application sent online', 'Leila and Karim Mansour filled the long form on the website at night.',
      ['Open the application. Both incomes and the property are in it.', 'Give it to an advisor.', 'It is already in the list of mortgage applications.'],
      { web: '/coordinator?case={application.online}', os: '/case-file/{application.online}' }],
  ],
  'sb-crm-assign-work': [
    [MANAGER, 'Share work out in one go', 'Numbers, leads and enquiries wait, and Grace already has a lot.',
      ['See how much each person has now.', 'Choose three leads and give them to Yousef.', 'Write one line why. It is saved with each lead.'],
      { web: '/assign-work', os: '/assign-work' }],
  ],
  'sb-crm-team-leads': [
    [MANAGER, 'What happened with each lead', 'Every lead of the team with its last call and the next date.',
      ['Filter by Grace.', 'Sort by “longest without a call”.', 'Move one lead to somebody who has time.'],
      { web: '/team-leads', os: '/team-leads' }],
  ],
  'sb-mw-consultations': [
    [ADVISOR, 'Prepare and log a meeting', 'One meeting with a client and one with a bank are in the list.',
      ['Open a past one and read the result.', 'Add a new meeting with place and time.'],
      { web: '/e/bank_consultations', os: '/records/bank_consultations' }],
  ],
  'sb-mw-mortgage-desk': [
    [ADVISOR, 'How much can he borrow?', 'Rahul Sharma earns AED 26,000 and pays AED 3,200 for a car.',
      ['Open his numbers. They come from the lead.', 'Look at the DBR. Above 50% no bank may say yes.', 'Change the years or the loan and watch the result.'],
      { web: '/mortgage-desk?ref={bwref.eligibility}', os: '/calculator' }],
    [ADVISOR, 'Three banks side by side', 'Maria Fernandez and her husband choose between three banks this week.',
      ['Open her comparison.', 'Hide the bank names if she should not see them yet.', 'Send it by WhatsApp or print it.'],
      { web: '/e/mortgage_proposals/{proposal}', os: '/records/mortgage_proposals/{proposal}' }],
  ],
  'sb-mw-mandate-kfs': [
    [ADVISOR, 'The client signs our agreement', 'Elena signed the agreement and the Key Facts Statement. Another client has not signed.',
      ['Open the signed one and see the date.', 'Send the open one again for signature.'],
      { web: '/e/client_mandates/{mandate}', os: '/records/client_mandates/{mandate}' }],
  ],
  'sb-crm-client-vault': [
    [OPS, 'Which papers are missing?', 'Ahmed Al Suwaidi sent most of his papers. Two are missing.',
      ['Open his folder. Missing papers are marked.', 'Send him the list by WhatsApp.', 'Add a file and mark it as checked.'],
      { web: '/client-vault', os: '/case-file/{login.papers}' }],
  ],
  'sb-mw-statement-check': [
    [OPS, 'Read the bank statements', 'The statements of Ahmed Al Suwaidi were read by the system.',
      ['Compare the salary on paper with the salary in the case.', 'Look at the loans it found and the lowest balance.', 'Read what a bank would ask about.'],
      { web: '/statement-check?case={login.papers}' }],
  ],
  'sb-ts-bank-forms': [
    [ADVISOR, 'Fill the form of a bank', 'The application form of a bank is filled from Elena’s case.',
      ['Open the form. Name, income and property are in it.', 'Change a field, sign it and save the PDF.'],
      { web: '/bank-forms' }],
  ],
  'sb-mw-case-logins': [
    [OPS, 'A bank asks for more papers', 'The bank wants audited accounts from James Carter, who has his own company.',
      ['Open the case and read the mail of the bank.', 'Ask the client for the paper.', 'Send it to the bank from here.'],
      { web: '/coordinator?case={login.submit}', os: '/case-file/{login.submit}' }],
    [OPS, 'From “sent” to “pre-approved”', 'Elena’s application went to two banks. One has answered with a yes.',
      ['Read both answers.', 'See amount, rate and until when the yes is good.', 'Press the next step: valuation.'],
      { web: '/coordinator?case={login.hero}', os: '/case-file/{login.hero}' }],
  ],
  'sb-mw-valuations': [
    [OPS, 'The value is lower than the price', 'Chen Wei’s home was valued AED 90,000 below the price.',
      ['Read how much more he must pay himself.', 'See the three sales that were sent to the bank for an appeal.', 'Save the answer of the bank when it comes.'],
      { web: '/e/case_valuations/{valuation.short}', os: '/records/case_valuations/{valuation.short}' }],
  ],
  'sb-mw-fol': [
    [OPS, 'A final offer must be signed in time', 'Sara Ibrahim’s final offer ends in 13 days. The property insurance is missing.',
      ['Read the conditions of the bank.', 'Mark the insurance as done when you have it.', 'Save the day she signs.'],
      { web: '/e/fol_records/{fol}', os: '/records/fol_records/{fol}' }],
  ],
  'sb-mw-noc': [
    [OPS, 'The developer holds the NOC back', 'AED 8,400 of service charges is open on David Okafor’s apartment.',
      ['See what is still to pay.', 'Change the state when the charges are paid.', 'The calendar shows when the NOC ends.'],
      { web: '/e/developer_nocs/{noc}', os: '/records/developer_nocs/{noc}' }],
  ],
  'sb-mw-manager-cheques': [
    [OPS, 'Cheques for the transfer day', 'Four cheques are needed for Nadia Khoury: seller, broker, land department, old bank.',
      ['Check name and amount of each one.', 'Mark who picked it up.', 'One is not ready yet. Follow it up today.'],
      { web: '/e/manager_cheques', os: '/records/manager_cheques' }],
  ],
  'sb-mw-dld-transfer': [
    [OPS, 'Transfer day', 'The trustee office is booked for the day after tomorrow at 10:30.',
      ['Check place, time and fees.', 'Read what the client must bring.', 'After the transfer, save the title deed number.'],
      { web: '/e/dld_mortgage_filings/{transfer}', os: '/records/dld_mortgage_filings/{transfer}' }],
  ],
  'sb-ac-commissions': [
    [OWNER, 'The bank owes us money', 'Peter Novak’s loan was paid out. The commission is not on the account yet.',
      ['See what the bank pays, what the advisor gets and what the partner gets.', 'Mark it as received.', 'Pay the advisor’s part. Two Owners must say yes.'],
      { web: '/commissions', os: '/office/commissions' }],
  ],
  'sb-mw-rate-reset': [
    [ADVISOR, 'Call before the rate goes up', 'Aisha Siddiqui’s fixed rate ends in 52 days. Another bank would save her AED 1,310 a month.',
      ['Open her line and read the numbers.', 'Call her and save the result.', 'If she says yes, start a new case from here.'],
      { web: '/e/rate_reset_schedules/{reset}', os: '/records/rate_reset_schedules/{reset}' }],
  ],
  'sb-mw-refunds': [
    [OWNER, 'A cancelled case', 'The seller stepped back, so Olga Ivanova gets money back.',
      ['Read what was paid and what is refunded.', 'Approve it. The other Owner must approve too.'],
      { web: '/e/deal_withdrawals/{withdrawal}', os: '/records/deal_withdrawals/{withdrawal}' }],
  ],

  // ------------------------------------------------------------------ Operations
  'sb-op-decisions': [
    [OWNER, 'Two Owners, one decision', 'A payout to a partner agency waits for both Owners.',
      ['Read who asks and why.', 'Press Approve. It says “1 of 2”.', 'Be Omar, the other Owner, and approve again. Now it counts.'],
      { web: '/decisions', os: '/approvals' }],
    [OWNER_2, 'Say no with a reason', 'Omar reads the same requests from his side.',
      ['Open a request and press Reject.', 'Write why. The person who asked gets the reason.'],
      { web: '/decisions', os: '/approvals' }],
  ],
  'sb-op-owner-suite': [
    [OWNER, 'The company on one page', 'Cases, visits, finished cases and tomorrow’s plan.',
      ['Read the last seven days.', 'Open the closing file of the finished case.', 'Change the plan for tomorrow.'],
      { web: '/owner-suite', os: '/reports' }],
  ],
  'sb-op-dashboard': [
    [MANAGER, 'How is the month going?', 'Fifteen cases with nine banks.',
      ['See which step takes longest.', 'Press a bar to open the cases behind it.'],
      { web: '/dashboard', os: '/' }],
  ],
  'sb-op-reports': [
    [MANAGER, 'Take the numbers to Excel', 'Applications, leads and results per person.',
      ['Choose a report and the dates.', 'Press Excel to save it.'],
      { web: '/reports', os: '/reports' }],
  ],
  'sb-op-calendar': [
    [OPS, 'What ends soon?', 'Tasks, valuations, the transfer and the day an offer ends are in one calendar.',
      ['Find the transfer the day after tomorrow.', 'Press an entry to open its record.'],
      { web: '/calendar', os: '/day-plan' }],
  ],
  'sb-op-inside': [
    [ADVISOR, 'Chat with the team', 'The sales team writes about a bank that answers late today.',
      ['Read the thread and answer.', 'React to a message, or answer one message only.', 'Call the group from the same place.'],
      { web: '/chat', inside: '/chat/{chat.sales}' }],
    [ADVISOR, 'WhatsApp with a client', 'Elena asked about the insurance on WhatsApp.',
      ['Open her conversation.', 'Try to send an answer. In the demo nothing leaves the system, and the app says so.'],
      { web: '/whatsapp', os: '/whatsapp', inside: '/' }],
    [ADVISOR, 'Who called, and when?', 'Five calls of today, with length and notes.',
      ['Look at a missed call.', 'Open the client behind the number.'],
      { web: '/inside/calls', os: '/phone', inside: '/calls' }],
  ],
  'sb-op-meetings': [
    [MANAGER, 'The weekly case review', 'A meeting of the sales team is planned for tomorrow. Last week’s has its notes.',
      ['Read last week’s notes and tasks.', 'Plan a new meeting. People get a link to the video room.'],
      { web: '/meetings', inside: '/calls' }],
  ],
  'sb-op-work-automations': [
    [OWNER, 'Reminders that send themselves', 'A rule reminds the advisor when a lead has no call for two days.',
      ['Open the rule and read it as a sentence.', 'Switch it off and on again.', 'Look at the plans for follow-ups: three messages in ten days.'],
      { web: '/automations' }],
  ],
  'sb-op-partner-agents': [
    [MANAGER, 'An agency that sends us clients', 'One agency works with us, one waits for a yes. Two clients came from the first.',
      ['Approve the agency that waits.', 'See the clients the other one sent and what it earned.', 'Write news for all agencies.'],
      { web: '/partners' }],
    [OWNER, 'Pay a partner', 'The agency earned its share of one case. The payout waits for both Owners.',
      ['Open the agency and check the case behind the payout.', 'Approve it in “Decisions”.'],
      { web: '/partners', os: '/records/partner_agencies' }],
  ],
  'sb-op-website-studio': [
    [MARKETING, 'Change a rate on the website', 'The rate offers, a banner and an article are ready to edit.',
      ['Change a rate and look at the preview.', 'In the demo the public website does not change.', 'See the forms people filled in.'],
      { web: '/website-studio' }],
  ],
  'sb-op-social-media': [
    [MARKETING, 'A post for everybody to share', 'A campaign is running. Yousef has posted, Grace has not.',
      ['Open the campaign: picture, text and where to post.', 'See who posted and check the link.', 'Approve one post.'],
      { web: '/social-media', os: '/social-media', inside: '/social-media' }],
    [ADVISOR_2, 'Post it and send the link', 'Grace still has to share this week’s post.',
      ['Copy the text and save the picture.', 'After posting, paste the link here.'],
      { web: '/social-media', os: '/social-media', inside: '/social-media' }],
  ],
  'sb-op-agreements': [
    [OWNER, 'An agreement that ends soon', 'The agreement with a bank ends in 65 days. We must say 60 days before if we want to change it.',
      ['Open the agreement and read the dates.', 'Add the new end date, or a task for the renewal.'],
      { web: '/e/contracts', os: '/records/contracts' }],
  ],
  'sb-op-company-records': [
    [ADMIN, 'Rules and papers of the company', 'Who may sign what, and what we do when something fails.',
      ['Open the rule about payments above AED 25,000.', 'Add a new rule or paper.'],
      { web: '/e/corporate_governance_items', os: '/records/corporate_governance_items' }],
  ],
  'sb-op-delete-requests': [
    [OWNER, 'Nothing disappears by itself', 'Priya asked to delete a lead that was entered twice.',
      ['Read the reason and what is in the record.', 'Approve it. The other Owner must agree too.', 'Until then the lead is still there.'],
      { web: '/recycle-bin', os: '/approvals' }],
  ],

  // ------------------------------------------------------------------ HR
  'sb-op-team-hr': [
    [HR, 'The file of a colleague', 'Nine people work here. Grace’s visa ends soon.',
      ['Open Grace: job, salary, papers, leave and warnings.', 'See what is missing in her file.', 'Read what she would get at the end of service.'],
      { web: '/team', os: '/person/{person.grace}' }],
  ],
  'sb-hr-desk': [
    [ADVISOR, 'Ask for leave', 'Yousef wants three days off next month.',
      ['Press “Ask for leave” and choose the days.', 'See how many days are left this year.', 'His manager and HR get the request.'],
      { web: '/hr-desk?new=leave', os: '/hr/new-leave' }],
    [HR, 'Approve leave', 'One request waits. The page shows who else is away on those days.',
      ['Open the request.', 'Approve it, or say no with a reason.', 'The attendance sheet changes by itself.'],
      { web: '/hr-desk?leave={leave.pending}', os: '/hr/leave' }],
    [HR, 'A salary certificate for a bank', 'A certificate for Yousef is made and stamped.',
      ['Open it and check the QR code.', 'Make a new one for Grace.', 'She finds it in her own papers.'],
      { web: '/hr-desk?tab=documents', os: '/hr/documents' }],
    [ADVISOR, 'My own commission and papers', 'Yousef sees his own part and nobody else’s.',
      ['Open the commission slip of the last months.', 'Save the salary certificate as PDF.'],
      { web: '/hr-desk', os: '/office/commissions' }],
  ],
  'sb-op-positions': [
    [HR, 'Who reports to whom?', 'Every position with its holder and its head.',
      ['Open a position and read what it is for.', 'One position is empty. Give it to somebody.'],
      { web: '/e/positions', os: '/records/positions' }],
  ],
  'sb-hr-attendance-sheet': [
    [HR, 'The month in one table', 'Present, late, absent and leave of nine people for two months.',
      ['Find Grace’s late days.', 'Correct one day and write why. Your name stays with the change.', 'Save the month as Excel.'],
      { web: '/attendance-sheet', os: '/attendance-sheet' }],
  ],
  'sb-hr-check-ins': [
    [HR, 'A check-in from home', 'The marketing lead started the day at home. It does not count until somebody looks at it.',
      ['Compare the face and the hand sign with what was asked.', 'Open the map: is this the place that was written?', 'Approve it, or do not accept it and write why.'],
      { web: '/check-ins', os: '/check-ins' }],
    [MANAGER, 'A visit that looks odd', 'Grace was at the bank for one minute only.',
      ['Open the visit: way, photo and times.', 'Ask Grace, then accept it with a note or do not accept it.'],
      { web: '/check-ins?tab=visits', os: '/check-ins?tab=visits' }],
    [ADMIN, 'Which internet is the office?', 'A check-in from the office internet counts at once.',
      ['Read which address is saved.', 'Try to add your own: the server compares your location first.'],
      { web: '/check-ins?tab=network', os: '/check-ins?tab=network' }],
  ],
  'sb-hr-pay-salaries': [
    [HR, 'Prepare the salaries', 'Last month is approved. This month is open.',
      ['Look at one person: days, deductions, commission.', 'Send the month to the Owners.', 'After the yes, save the bank file (WPS).'],
      { web: '/pay-salaries', os: '/pay-salaries' }],
    [OWNER, 'Approve and pay', 'The Owner checks the total and each person.',
      ['Compare with the month before.', 'Approve. Payslips go to everybody.'],
      { web: '/pay-salaries', os: '/pay-salaries' }],
  ],
  'sb-op-reception-qr': [
    [ADMIN, 'Check in at reception', 'The screen at the door shows a new code every few seconds.',
      ['Open the screen. The code changes every 20 seconds.', 'Scan the badge of a colleague whose camera does not work.', 'Print the poster. It opens the check-in page, but does not count by itself.'],
      { web: '/reception-qr', os: '/check-in' }],
  ],
  'sb-op-field-visits': [
    [ADVISOR, 'A visit at a bank', 'One visit ended yesterday with a report. Start a new one.',
      ['Start it: the place is saved.', 'Press “I have arrived” and take the photo.', 'Finish it with the result. A manager sees the way, the photo and the times.'],
      { web: '/field-duty', os: '/field-duty' }],
    [MANAGER, 'Who is outside now?', 'The map shows people on a visit, and only during the visit.',
      ['Find Grace on the map.', 'Open her visit.'],
      { web: '/field-live', os: '/team-day' }],
  ],
  'sb-hr-warnings': [
    [ADVISOR_2, 'Read and answer a notice', 'Grace got a written notice for being late.',
      ['Read it.', 'Write your side.', 'Accept that you have read it. This is not a yes to what it says.'],
      { web: '/warnings', os: '/office/warning?id={warning}' }],
    [HR, 'Write a notice', 'HR sees who has read which notice.',
      ['Look at the state of Grace’s notice.', 'Start a new one. The attendance of the person is next to it.'],
      { web: '/warnings', os: '/office/warnings' }],
  ],
  'sb-op-company-vault': [
    [HR, 'Papers that end soon', 'Licences, insurance, passports and visas with a warning before they end.',
      ['Open “Ends soon”. Grace’s visa is there.', 'Add the new paper. The warning goes away.'],
      { web: '/company-vault', os: '/hr/documents' }],
  ],
  'sb-op-onboarding-kits': [
    [HR, 'The first day of a new colleague', 'A checklist, the guide of the role and the brand files.',
      ['Choose a role and read its first week.', 'Open the brand files: logo, card, letter head.'],
      { web: '/onboarding-kits' }],
  ],
  'sb-op-digital-cards': [
    [ADVISOR, 'A business card with a QR code', 'Yousef has a card with a code, but no photo yet.',
      ['Let somebody scan the code: his page opens and saves his number.', 'Press “Edit details and photo”, choose a photo and press “Save”.', 'Look at the badge and the other cards: the photo is on them too.'],
      { web: '/digital-cards', os: '/digital-card' }],
    [ADVISOR_2, 'A post in your own words', 'Grace wrote her own headline and put her photo on the post.',
      ['Go to “Post” and press “Edit”.', 'Change the words, use your own picture, or choose what is shown. The preview follows.', 'Press “Save”. The web and the phone app now show the same.', 'Want ours again? Press “Back to the Betterway design”.'],
      { web: '/digital-cards', os: '/digital-card' }],
    [ADVISOR_2, 'A new profile photo', 'Changed once, new everywhere: menu, team list, badge, cards and both apps.',
      ['On the web press your name, then “Change my photo”. In the apps press your photo under “Me” or “You”.', 'Choose a photo and press “Save”.', 'Switch to another person: they see the new photo too.'],
      { web: '/profile', os: '/profile', inside: '/me' }],
  ],
  'sb-ts-academy': [
    [ADVISOR_2, 'Learn and take the quiz', 'Grace finished two lessons and is in the middle of the third.',
      ['Go on where she stopped.', 'Take the quiz. The result is saved.'],
      { web: '/academy', os: '/academy', inside: '/academy' }],
  ],

  // ------------------------------------------------------------------ Accounts
  'sb-ac-invoices': [
    [ADMIN, 'Invoice a bank', 'A tax invoice for a commission is ready. VAT is counted by itself.',
      ['Open the invoice and check name and tax number.', 'Print it or save the PDF.', 'Make a new one from a finished case.'],
      { web: '/e/invoices/{invoice}', os: '/office/invoices' }],
  ],
  'sb-ac-invoice-studio': [
    [ADMIN, 'An invoice in two languages', 'One finished design in English and Arabic.',
      ['Open it and change a line.', 'Choose another layout.', 'Make a proforma from it.'],
      { web: '/invoice-designer', os: '/office/invoice?id={custominvoice}' }],
  ],
  'sb-ac-receipts': [
    [ADMIN, 'Money has arrived', 'One bank paid in full, another only a part.',
      ['Open a receipt and see which invoice it pays.', 'The invoice says “Paid” or “Partially paid” by itself.', 'Add a new one.'],
      { web: '/e/receipts', os: '/records/receipts' }],
  ],
  'sb-ac-payments': [
    [ADMIN, 'Money we paid', 'The phone company was paid.',
      ['Open the payment and see which bill it belongs to.', 'Add a new one.'],
      { web: '/e/payments', os: '/records/payments' }],
  ],
  'sb-ac-bills': [
    [ADMIN, 'A bill is due next week', 'The office rent is due in seven days.',
      ['Open the bill.', 'Save the payment from here.'],
      { web: '/e/bills', os: '/records/bills' }],
  ],
  'sb-ac-expenses': [
    [ADMIN, 'Approve what staff spent', 'One claim waits, one is paid, and the petty cash box has entries.',
      ['Open the claim and look at the receipt.', 'Approve it and mark it as paid.', 'Count the petty cash box.'],
      { web: '/expenses', os: '/expenses' }],
  ],
  'sb-ac-bank-matching': [
    [ADMIN, 'Match the bank account', 'Four lines of the bank statement are uploaded.',
      ['See the invoice or bill the system suggests for each line.', 'Accept one.', 'The line without a match stays open.'],
      { web: '/finance/bank-import' }],
  ],
  'sb-ac-pnl-vat': [
    [OWNER, 'Profit, loss and VAT', 'The figures come from invoices, bills and expenses.',
      ['Read the profit of this year.', 'Open the VAT return and see each box.'],
      { web: '/finance/year-end' }],
  ],
  'sb-ac-withdrawals': [
    [OWNER_2, 'An Owner takes money out', 'Layla asked for AED 40,000. Omar has to agree.',
      ['Read the request.', 'Approve it, or say no with a reason.'],
      { web: '/withdrawals', os: '/approvals' }],
  ],
  'sb-ac-kyc-aml': [
    [OWNER, 'Check a client before we start', 'One client is checked, one needs a closer look: a company paid part of the fees.',
      ['Open the check with the high risk.', 'Read what was asked and answered.', 'See the report that is being prepared. Never tell the client about it.'],
      { web: '/compliance', os: '/records/kyc_checks' }],
  ],

  // ------------------------------------------------------------------ Tools
  'sb-ac-doc-studio': [
    [ADMIN, 'A letter filled from a case', 'Forty templates, from the bank letter to the agreement.',
      ['Choose a template and a client.', 'Check the text and save it as PDF or Word.'],
      { web: '/studio', os: '/letters' }],
  ],
  'sb-ts-word': [
    [ADMIN, 'Write your own letter', 'A letter to a landlord is saved.',
      ['Open it and change a sentence.', 'Save as PDF with the letter head.'],
      { web: '/word-studio', os: '/letters' }],
  ],
  'sb-ts-pdf-ocr': [
    [ADVISOR, 'Put papers into one PDF', 'Banks want one file, not ten photos.',
      ['Add two files and join them.', 'Take a page out, or turn it.', 'Read the number of an Emirates ID from a photo.'],
      { web: '/document-tools', os: '/scan' }],
  ],
  'sb-ac-files-esign': [
    [ADMIN, 'Find any file', 'Every paper of the demo cases, and who has signed what.',
      ['Search for “Rossi”.', 'Open the request for a signature that waits.'],
      { web: '/documents', os: '/records/generated_docs' }],
  ],
  'sb-ts-calculators': [
    [ADVISOR, 'Work out the costs of buying', 'What does a home for AED 2 million cost in cash on the first day?',
      ['Open “Cash to buy”.', 'Change the price and share the result.', 'Try the one for changing the bank.'],
      { web: '/calculators', os: '/utilities' }],
  ],
  'sb-ts-amortization': [
    [ADVISOR, 'Every payment for 25 years', 'A sheet for Elena Rossi with three banks is saved.',
      ['Open it and scroll through the months.', 'Add an extra payment and see how much interest it saves.', 'Print it or open it in Excel.'],
      { web: '/amortization' }],
  ],
  'sb-ts-ai': [
    [ADVISOR, 'Ask the assistant', 'A saved talk about papers for a client with an own company.',
      ['Read the talk.', 'Ask something new. The demo is not connected to an AI provider and says so.'],
      { web: '/ai', os: '/translator' }],
  ],
  'sb-ts-lists': [
    [ADMIN, 'Your own list', 'Priya keeps a list of who has which key.',
      ['Add a line.', 'Add a column.'],
      { web: '/lists' }],
  ],
  'sb-ts-mobile': [
    [ADVISOR, 'Put the apps on a phone', 'Betterway OS for work, Betterway Inside for calls and chat.',
      ['Scan the code with an Android phone.', 'On an iPhone, open the page and add it to the Home Screen.', 'Sign in to the app with the same demo account.'],
      { web: '/mobile-apps', os: '/apps', inside: '/apps' }],
  ],

  // ------------------------------------------------------------------ Settings
  'sb-ts-company-settings': [
    [OWNER, 'Rules of the company', 'Work hours, leave days, VAT and the company’s own details.',
      ['Change the time from which somebody counts as late.', 'The attendance of the next day follows the new rule.'],
      { web: '/admin/settings' }],
  ],
  'sb-ts-staff-accounts': [
    [OWNER, 'Add and stop an account', 'Nine accounts, one for each person.',
      ['Look at the last sign-in of each person.', 'Stop an account, then start it again.'],
      { web: '/admin/users' }],
  ],
  'sb-ts-roles': [
    [OWNER, 'Who may open what?', 'Seven roles. Extra pages can be given to one person.',
      ['Choose “Advisor” and read the list.', 'Take one page away. Be Yousef and see that it is gone.'],
      { web: '/admin/roles' }],
  ],
  'sb-ts-integrations': [
    [OWNER, 'What is connected?', 'In the demo nothing is connected to the outside, on purpose.',
      ['Read what each connection is for.', 'Look at the log of the last runs.'],
      { web: '/integrations' }],
  ],
  'sb-ts-customise': [
    [OWNER, 'Change the menu', 'Rename a page or hide one nobody uses.',
      ['Hide a page and look at the menu.', 'Bring it back.'],
      { web: '/customise-ui' }],
  ],
  'sb-ts-backups': [
    [OWNER, 'Save everything', 'All data as one Excel file, and a copy of the database.',
      ['Save the Excel file and open it.', 'The database copy is only for the real system.'],
      { web: '/admin/backup' }],
  ],
  'sb-ts-audit': [
    [OWNER, 'Who changed what?', 'Every change of the demo is in the list, with the old and the new value.',
      ['Search for “Rossi”.', 'Open a line and compare before and after.'],
      { web: '/admin/audit' }],
  ],

  // ------------------------------------------------------------------ Phone apps
  [PHONE_AREA]: [
    [ADVISOR_2, 'Check in with the phone', 'A live photo first, then the place.',
      ['Press “Check in” and take the photo with the hand sign.', 'Press “I am at the office”. You are somewhere else, so it says why it does not count.', 'Try “Outside the office”: a manager gets it to approve.'],
      { os: '/check-in' }],
    [ADVISOR, 'Scan papers with the camera', 'A client hands over an Emirates ID and a salary letter.',
      ['Take two photos. The edges are cut by itself.', 'Save one PDF into the case.'],
      { os: '/scan' }],
    [ADVISOR, 'Open the app with a fingerprint', 'No password every morning.',
      ['Switch it on.', 'Close the app and open it again.'],
      { os: '/bio-setup' }],
    [ADVISOR, 'Talk in two languages', 'The client speaks Arabic, you speak English.',
      ['Write a sentence and choose the language.', 'The demo has no connection to the translation service and says so.'],
      { os: '/translator' }],
    [MANAGER, 'Your team’s day in your pocket', 'Who is in, who is outside and who has not written the day.',
      ['Open one person.', 'Send a short question.'],
      { os: '/team-day' }],
    [ADVISOR, 'Work in Betterway Inside', 'The small app for calls, chat and WhatsApp.',
      ['Open the leads. The protected client has no name and no number.', 'Call a colleague with video.', 'Switch to Betterway OS from the profile.'],
      { inside: '/leads' }],
    [OWNER, 'Approve from anywhere', 'A payout to a partner waits for a yes.',
      ['Open the request.', 'Approve with your fingerprint.'],
      { os: '/approvals' }],
  ],
}

export const DEMO_SCENARIOS: DemoScenario[] = Object.entries(BOOK).flatMap(([desk, list]) =>
  list.map(([seat, title, story, steps, links], i) => ({ id: `${desk.replace(/^sb-/, '')}-${i + 1}`, desk, seat, title, story, steps, ...links })),
)
