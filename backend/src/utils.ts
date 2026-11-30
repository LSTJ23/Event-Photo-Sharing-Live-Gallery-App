import { randomBytes } from "crypto";

/**
 * Generates a secure temporary password suitable for organizer account creation.
 * Length: 16 characters
 * Contains: uppercase, lowercase, digits, special characters
 */
export function generateTemporaryPassword(): string {
  const uppercase = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const lowercase = "abcdefghijklmnopqrstuvwxyz";
  const digits = "0123456789";
  const special = "!@#$%^&*-_=+";
  
  const allChars = uppercase + lowercase + digits + special;
  const minLength = 16;
  
  // Ensure we have at least one char from each required set
  const password: string[] = [];
  password.push(uppercase[randomBytes(1)[0] % uppercase.length]);
  password.push(lowercase[randomBytes(1)[0] % lowercase.length]);
  password.push(digits[randomBytes(1)[0] % digits.length]);
  password.push(special[randomBytes(1)[0] % special.length]);
  
  // Fill the rest with random characters from all sets
  for (let i = password.length; i < minLength; i++) {
    password.push(allChars[randomBytes(1)[0] % allChars.length]);
  }
  
  // Shuffle the array
  for (let i = password.length - 1; i > 0; i--) {
    const j = randomBytes(1)[0] % (i + 1);
    [password[i], password[j]] = [password[j], password[i]];
  }
  
  return password.join("");
}
