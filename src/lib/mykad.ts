// Reads MyKad details directly from the scanned card (ML Kit Text Recognition)
// IC number format: YYMMDD-PB-###G  (last digit: odd = male, even = female)
// Name is found by POSITION: the line(s) right below the IC number, above the address

const IC_PATTERN = /(\d{6})\s*-?\s*(\d{2})\s*-?\s*(\d{4})/;

export type MyKadInfo = {
  name: string | null;
  birthDate: string; // YYYY-MM-DD
  age: number;
  gender: 'Male' | 'Female';
  religion: string | null;
};

type OcrLine = { text: string; top: number; left: number; height: number; block: number };

const titleCase = (s: string) =>
  s
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');

// All text lines on the card with their position and text block, sorted top to bottom
function getLines(result: any): OcrLine[] {
  const lines: OcrLine[] = [];
  (result.blocks ?? []).forEach((block: any, blockIndex: number) => {
    for (const line of block.lines ?? []) {
      lines.push({
        text: String(line.text).trim().toUpperCase(),
        top: line.frame?.top ?? 0,
        left: line.frame?.left ?? 0,
        height: line.frame?.height ?? 0,
        block: blockIndex,
      });
    }
  });
  return lines.filter((l) => l.text).sort((a, b) => a.top - b.top || a.left - b.left);
}

// A line that only has letters and name symbols (no numbers)
const isNameText = (t: string) => !/\d/.test(t) && /^[A-Z@'\/.\- ]{3,}$/.test(t);

// Is "next" the second line of the same name (not the address)?
// Same text block + very small gap + starts at almost the same left position
function isNameContinuation(first: OcrLine, next: OcrLine) {
  const h = first.height || next.height || 1;
  const gap = next.top - (first.top + first.height);
  const sameBlock = next.block === first.block;
  const closeBelow = gap >= -h * 0.3 && gap <= h * 0.6;
  const sameLeft = Math.abs(next.left - first.left) <= h * 1.5;
  return sameBlock && closeBelow && sameLeft;
}

export async function readMyKad(result: any): Promise<{ info?: MyKadInfo; error?: string }> {
  const raw = String(result.text ?? '').toUpperCase();
  const lines = getLines(result);

  // Rule 1: Malaysian citizens only (MyPR / MyKAS cards print their card type)
  if (/\b(MYPR|MYKAS)\b/.test(raw)) {
    return { error: 'Only MyKad (Malaysian citizens) is accepted.' };
  }

  // Rule 2: IC number must be found on the card
  const icIndex = lines.findIndex((l) => IC_PATTERN.test(l.text));
  const m = (icIndex >= 0 ? lines[icIndex].text : raw).match(IC_PATTERN);
  if (!m) return { error: "We couldn't read your IC number. Please scan again in good lighting." };
  const digits = `${m[1]}${m[2]}${m[3]}`;

  // Rule 3: birth date (first 6 digits) must be a real date
  const yy = parseInt(digits.slice(0, 2), 10);
  const mm = parseInt(digits.slice(2, 4), 10);
  const dd = parseInt(digits.slice(4, 6), 10);
  const now = new Date();
  const year = (yy > now.getFullYear() % 100 ? 1900 : 2000) + yy;
  const birth = new Date(year, mm - 1, dd);
  if (birth.getFullYear() !== year || birth.getMonth() !== mm - 1 || birth.getDate() !== dd) {
    return { error: 'The IC number is not valid. Please scan again.' };
  }

  // Rule 4: must be 18 or older
  let age = now.getFullYear() - year;
  if (now < new Date(now.getFullYear(), mm - 1, dd)) age--;
  if (age < 18) return { error: 'You must be 18 or older to use SafeMate Trip.' };

  // Gender from the last digit of the IC number (odd = male, even = female)
  const gender: 'Male' | 'Female' = parseInt(digits[11], 10) % 2 === 1 ? 'Male' : 'Female';

  // Name by position:
  // 1. The first letter-only line below the IC number is the start of the name.
  // 2. A second line is added ONLY if it is in the same text block, right below it,
  //    and starts at the same left position. Anything further away is the address.
  const nameLines: string[] = [];
  if (icIndex >= 0) {
    let first: OcrLine | null = null;
    for (let i = icIndex + 1; i < lines.length; i++) {
      const line = lines[i];
      if (!first) {
        if (/\d/.test(line.text)) break; // address reached before any name
        if (isNameText(line.text)) {
          first = line;
          nameLines.push(line.text);
        }
        continue;
      }
      // Second line check
      if (isNameText(line.text) && isNameContinuation(first, line)) {
        nameLines.push(line.text);
      }
      break; // only ever look at the one line right after the first name line
    }
  }
  const name = nameLines.length ? titleCase(nameLines.join(' ')) : null;

  // Religion: MyKad prints ISLAM on its own line for Muslims only (other religions are not printed)
  const religion = lines.some((l) => l.text === 'ISLAM') ? 'Islam' : null;

  const birthDate = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  return { info: { name, birthDate, age, gender, religion } };
}