export interface PasscodeStrengthCheck {
  minLength: boolean;
  hasUpperAndLower: boolean;
  hasDigitAndSymbol: boolean;
  noCommonWordOrSpace: boolean;
  isValid: boolean;
  error?: string;
}

const DISALLOWED_PASSCODE_TERMS = [
  'admin',
  'pengelola',
  'password',
  'passcode',
  'qwerty',
  '123456',
  'garudaspark',
  'gsih',
];

export function evaluatePasscodeStrength(raw: string): PasscodeStrengthCheck {
  const value = String(raw || '');
  const minLength = value.length >= 10 && value.length <= 64;
  const hasUpperAndLower = /[A-Z]/.test(value) && /[a-z]/.test(value);
  const hasDigitAndSymbol = /\d/.test(value) && /[^A-Za-z0-9\s]/.test(value);
  const lower = value.toLowerCase();
  const hasSpace = /\s/.test(value);
  const hasCommonTerm = DISALLOWED_PASSCODE_TERMS.some((term) =>
    lower.includes(term),
  );
  const noCommonWordOrSpace = !hasSpace && !hasCommonTerm;

  const isValid =
    minLength && hasUpperAndLower && hasDigitAndSymbol && noCommonWordOrSpace;

  let error: string | undefined;
  if (!minLength) {
    error = 'Passcode minimal 10 karakter (maksimal 64 karakter).';
  } else if (!hasUpperAndLower) {
    error = 'Passcode wajib memadukan huruf besar (A-Z) dan huruf kecil (a-z).';
  } else if (!hasDigitAndSymbol) {
    error =
      'Passcode wajib mengandung minimal 1 angka (0-9) dan 1 simbol (!@#$%^&*).';
  } else if (hasSpace) {
    error = 'Passcode tidak boleh mengandung spasi.';
  } else if (hasCommonTerm) {
    error =
      'Passcode tidak boleh mengandung kata umum seperti admin, pengelola, password, gsih, atau garudaspark.';
  }

  return {
    minLength,
    hasUpperAndLower,
    hasDigitAndSymbol,
    noCommonWordOrSpace,
    isValid,
    error,
  };
}
