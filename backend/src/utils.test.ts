import { describe, it, expect, vi, beforeEach } from "vitest";
import { generateTemporaryPassword } from "./utils.js";

describe("generateTemporaryPassword", () => {
  it("should generate a 16-character password", () => {
    const password = generateTemporaryPassword();
    expect(password).toHaveLength(16);
  });

  it("should contain uppercase letters", () => {
    const password = generateTemporaryPassword();
    expect(/[A-Z]/.test(password)).toBe(true);
  });

  it("should contain lowercase letters", () => {
    const password = generateTemporaryPassword();
    expect(/[a-z]/.test(password)).toBe(true);
  });

  it("should contain digits", () => {
    const password = generateTemporaryPassword();
    expect(/[0-9]/.test(password)).toBe(true);
  });

  it("should contain special characters", () => {
    const password = generateTemporaryPassword();
    expect(/[!@#$%^&*\-_=+]/.test(password)).toBe(true);
  });

  it("should generate different passwords on each call", () => {
    const password1 = generateTemporaryPassword();
    const password2 = generateTemporaryPassword();
    const password3 = generateTemporaryPassword();
    
    // With 16 chars from 4+ character sets, collision chance is astronomically small
    expect(password1).not.toBe(password2);
    expect(password2).not.toBe(password3);
    expect(password1).not.toBe(password3);
  });

  it("should only contain valid characters", () => {
    const password = generateTemporaryPassword();
    const validChars = /^[A-Za-z0-9!@#$%^&*\-_=+]+$/;
    expect(validChars.test(password)).toBe(true);
  });
});
