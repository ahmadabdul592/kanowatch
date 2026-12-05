import bcrypt from 'bcryptjs';
import { closeDb, initSchema, one, rows, transaction } from './db.js';
import { AREAS } from './utils/areas.js';
import { generateTrackingCode } from './utils/tracking.js';

export const DEMO_ACCOUNTS = {
  admin: { email: 'admin@kanowatch.ng', password: 'Admin@1234' },
  officer: { email: 'officer@kanowatch.ng', password: 'Officer@1234' },
  citizen: { email: 'citizen@kanowatch.ng', password: 'Citizen@1234' },
};

const CATEGORIES = [
  ['Theft', 'theft', 'Stealing of personal property such as phones, bags or bicycles', '#f59e0b'],
  ['Burglary', 'burglary', 'Unlawful entry into a home, shop or office', '#f97316'],
  ['Assault', 'assault', 'Physical attack or threat of violence against a person', '#ef4444'],
  ['Robbery', 'robbery', 'Theft using force, threat or a weapon', '#dc2626'],
  ['Vandalism', 'vandalism', 'Deliberate damage to public or private property', '#a855f7'],
  ['Fraud & Cybercrime', 'fraud-cybercrime', 'Scams, online fraud and identity theft', '#3b82f6'],
  ['Drug Offence', 'drug-offence', 'Sale, possession or use of controlled substances', '#8b5cf6'],
  ['Public Disturbance', 'public-disturbance', 'Noise, disorderly conduct or nuisance in public', '#14b8a6'],
  ['Traffic Offence', 'traffic-offence', 'Dangerous driving and traffic law violations', '#64748b'],
  ['Sexual Offence', 'sexual-offence', 'Sexual violence or harassment (aggregate display only)', '#ec4899'],
  ['Domestic Violence', 'domestic-violence', 'Violence or abuse within a household', '#f43f5e'],
  ['Suspicious Activity', 'suspicious-activity', 'Unusual behaviour or activity that may indicate crime', '#eab308'],
];

const TEMPLATES = {
  theft: [
    ['Phone snatched at bus stop', 'Two men on a motorcycle snatched a phone from a passenger waiting at the bus stop and sped away towards the market road.'],
    ['Bag stolen from shop counter', 'A customer left a handbag on the counter while inspecting goods. A young man took the bag and left the shop unnoticed until the owner returned.'],
    ['Laptop taken from parked car', 'A laptop bag was taken from the back seat of a car parked outside an office while the driver was briefly away.'],
  ],
  burglary: [
    ['Shop broken into overnight', 'The rear shutter of a provision shop was forced open overnight and cartons of goods were removed. The padlock was found broken on the ground.'],
    ['House window forced open', 'A ground floor window was forced open while the family was away. A television and a generator were taken from the sitting room.'],
  ],
  assault: [
    ['Fight outside viewing centre', 'A disagreement after a football match escalated into a physical fight. One person sustained a cut above the eye and was taken for treatment.'],
    ['Attacked on walk home', 'A resident was attacked by two men while walking home in the evening and sustained injuries to the arm.'],
  ],
  robbery: [
    ['Armed robbery at filling station', 'Three men armed with knives robbed the attendant at a filling station and escaped with cash from the till.'],
    ['Robbery at ATM point', 'A customer was robbed at knifepoint shortly after withdrawing money at an ATM. The suspects fled on a motorcycle.'],
  ],
  vandalism: [
    ['Street lights destroyed', 'Several solar street lights along the road were smashed and the panels removed, leaving the stretch dark at night.'],
    ['Graffiti on public wall', 'The perimeter wall of the community centre was defaced with graffiti overnight.'],
  ],
  'fraud-cybercrime': [
    ['Fake transfer scam', 'A shop owner received a fake bank transfer alert for goods worth a large amount. The buyer left with the goods before the fraud was noticed.'],
    ['Phishing message targeting residents', 'Residents received messages claiming to be from a bank asking them to confirm account details through a link.'],
  ],
  'drug-offence': [
    ['Suspected drug dealing near school', 'Young men were seen exchanging small packages with buyers near the school gate in the afternoon.'],
  ],
  'public-disturbance': [
    ['Loud gathering past midnight', 'A loud party continued past midnight with amplified music and shouting, disturbing the neighbourhood.'],
    ['Group blocking the road', 'A group of youths blocked the road with a broken tricycle and harassed motorists.'],
  ],
  'traffic-offence': [
    ['Dangerous driving on ring road', 'A driver was overtaking on the wrong side of the road at high speed and nearly knocked down pedestrians.'],
  ],
  'sexual-offence': [
    ['Harassment reported near market', 'A woman reported being followed and harassed by a man near the market entrance.'],
  ],
  'domestic-violence': [
    ['Disturbance at residence', 'Neighbours reported repeated shouting and sounds of a struggle from a house. A woman was seen with visible injuries.'],
  ],
  'suspicious-activity': [
    ['Men surveying houses at night', 'Two men were seen walking slowly past houses and looking into compounds in the late evening.'],
    ['Unattended package near station', 'A bag was left unattended near the transport station for more than an hour, prompting concern from traders.'],
  ],
};

const STATUS_PATTERN = [
  'pending', 'pending', 'verified', 'investigating', 'resolved', 'verified', 'rejected',
  'pending', 'verified', 'investigating', 'resolved', 'verified', 'resolved', 'pending',
  'verified', 'investigating', 'verified', 'rejected', 'pending', 'verified', 'resolved',
  'investigating', 'verified', 'resolved', 'pending', 'verified', 'investigating', 'resolved',
  'verified', 'pending', 'verified', 'resolved', 'investigating', 'verified',
];

function mulberry32(seed) {
  return function random() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(20261202);
const pick = (list) => list[Math.floor(random() * list.length)];

export async function seedDatabase() {
  const existing = await one('SELECT COUNT(*)::int AS count FROM incidents');
  if (existing?.count > 0) {
    return { seeded: false, incidents: existing.count };
  }

  const [admin, officer, citizen] = await Promise.all([
    one('SELECT user_id FROM users WHERE email = $1', [DEMO_ACCOUNTS.admin.email]),
    one('SELECT user_id FROM users WHERE email = $1', [DEMO_ACCOUNTS.officer.email]),
    one('SELECT user_id FROM users WHERE email = $1', [DEMO_ACCOUNTS.citizen.email]),
  ]);

  const adminId =
    admin?.user_id ||
    (
      await one(
        `INSERT INTO users (full_name, email, phone, password_hash, role)
         VALUES ('Aisha Bello', $1, '+2348030000001', $2, 'admin')
         RETURNING user_id`,
        [DEMO_ACCOUNTS.admin.email, bcrypt.hashSync(DEMO_ACCOUNTS.admin.password, 12)],
      )
    ).user_id;

  if (!officer) {
    await one(
      `INSERT INTO users (full_name, email, phone, password_hash, role)
       VALUES ('Musa Danjuma', $1, '+2348030000002', $2, 'admin')`,
      [DEMO_ACCOUNTS.officer.email, bcrypt.hashSync(DEMO_ACCOUNTS.officer.password, 12)],
    );
  }

  const citizenId =
    citizen?.user_id ||
    (
      await one(
        `INSERT INTO users (full_name, email, phone, password_hash, role)
         VALUES ('Fatima Yusuf', $1, '+2348030000003', $2, 'citizen')
         RETURNING user_id`,
        [DEMO_ACCOUNTS.citizen.email, bcrypt.hashSync(DEMO_ACCOUNTS.citizen.password, 12)],
      )
    ).user_id;

  const categories = new Map();
  for (const [name, slug, description, color] of CATEGORIES) {
    const row = await one(
      `INSERT INTO categories (name, slug, description, color, is_sensitive)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING category_id, slug, name`,
      [name, slug, description, color, slug === 'sexual-offence'],
    );
    categories.set(row.slug, row);
  }

  const slugs = Object.keys(TEMPLATES);
  const statuses = STATUS_PATTERN;
  const usedCodes = new Set();
  const now = new Date();
  let created = 0;

  await transaction(async (tx) => {
    for (let index = 0; index < statuses.length; index += 1) {
      const status = statuses[index];
      const slug = slugs[index % slugs.length];
      const category = categories.get(slug);
      const [title, description] = pick(TEMPLATES[slug]);
      const area = AREAS[(index * 3 + 1) % AREAS.length];
      const latitude = area.lat + (random() - 0.5) * 0.018;
      const longitude = area.lng + (random() - 0.5) * 0.018;

      const daysAgo =
        status === 'pending' ? Math.floor(random() * 2) : 2 + Math.floor(random() * 27);
      const occurred = new Date(now.getTime() - daysAgo * 86400000 - Math.floor(random() * 10) * 3600000);
      const submitted = new Date(occurred.getTime() + Math.floor(random() * 4 + 1) * 1800000);
      if (submitted > now) submitted.setTime(now.getTime() - 3600000);

      let trackingCode = generateTrackingCode();
      while (usedCodes.has(trackingCode)) trackingCode = generateTrackingCode();
      usedCodes.add(trackingCode);

      // Roughly one third of reports come from the demo citizen account; the rest are anonymous.
      const anonymous = index % 3 !== 0;
      const reporterId = anonymous ? null : citizenId;

      const incident = await tx.query(
        `INSERT INTO incidents
           (user_id, category_id, tracking_code, title, description, latitude, longitude,
            occurred_at, status, is_anonymous, verified_by, verified_at, rejection_reason, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $14)
         RETURNING incident_id`,
        [
          reporterId,
          category.category_id,
          trackingCode,
          title,
          description,
          latitude,
          longitude,
          occurred.toISOString(),
          status,
          anonymous,
          ['pending', 'rejected'].includes(status) ? null : adminId,
          ['pending', 'rejected'].includes(status) ? null : submitted.toISOString(),
          status === 'rejected' ? 'The report could not be corroborated at the stated location.' : null,
          submitted.toISOString(),
        ],
      );
      const incidentId = incident.rows[0].incident_id;
      created += 1;

      await tx.query(
        `INSERT INTO status_log (incident_id, changed_by, old_status, new_status, note, created_at)
         VALUES ($1, NULL, NULL, 'pending', 'Report submitted', $2)`,
        [incidentId, submitted.toISOString()],
      );

      if (status !== 'pending') {
        const verifiedAt = new Date(submitted.getTime() + 3 * 3600000);
        await tx.query(
          `INSERT INTO status_log (incident_id, changed_by, old_status, new_status, note, created_at)
           VALUES ($1, $2, 'pending', 'verified', 'Report reviewed and verified', $3)`,
          [incidentId, adminId, verifiedAt.toISOString()],
        );
        if (status === 'investigating' || status === 'resolved') {
          await tx.query(
            `INSERT INTO status_log (incident_id, changed_by, old_status, new_status, note, created_at)
             VALUES ($1, $2, 'verified', 'investigating', 'Assigned for field follow-up', $3)`,
            [incidentId, adminId, new Date(verifiedAt.getTime() + 86400000).toISOString()],
          );
        }
        if (status === 'resolved') {
          await tx.query(
            `INSERT INTO status_log (incident_id, changed_by, old_status, new_status, note, created_at)
             VALUES ($1, $2, 'investigating', 'resolved', 'Incident closed after follow-up', $3)`,
            [incidentId, adminId, new Date(verifiedAt.getTime() + 2 * 86400000).toISOString()],
          );
        }
        if (status === 'rejected') {
          await tx.query(
            `INSERT INTO status_log (incident_id, changed_by, old_status, new_status, note, created_at)
             VALUES ($1, $2, 'pending', 'rejected', 'Could not be corroborated at the stated location', $3)`,
            [incidentId, adminId, new Date(submitted.getTime() + 2 * 3600000).toISOString()],
          );
        }
      }

      if (reporterId) {
        const message =
          status === 'pending'
            ? `Your report ${trackingCode} was received and is awaiting verification.`
            : status === 'rejected'
              ? `Your report ${trackingCode} was reviewed and rejected.`
              : `Your report ${trackingCode} was verified and published to the live map.`;
        await tx.query(
          `INSERT INTO notifications (user_id, incident_id, message, is_read, created_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [reporterId, incidentId, message, index % 5 === 0, submitted.toISOString()],
        );
      }
    }
  });

  return { seeded: true, incidents: created };
}

const isDirectRun = process.argv[1] && import.meta.url === `file://${process.argv[1]}`;
if (isDirectRun) {
  await initSchema();
  const result = await seedDatabase();
  console.log(result.seeded ? `Seeded ${result.incidents} incidents.` : 'Database already contains incidents.');
  await closeDb();
}
