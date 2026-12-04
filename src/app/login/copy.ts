/** Every message on the login, sign-up and password-reset screens. Edit the wording here. */
export const AUTH = {
  // Field checks, shown under the field before anything is sent
  emailMissing: "Enter your email address.",
  emailInvalid: "That does not look like an email address.",
  passwordMissing: "Enter your password.",
  passwordShort: "Use at least 8 characters for your password.",
  confirmMissing: "Enter your new password again to confirm it.",
  codeInvalid: "Enter the 6-digit code from your email.",
  usernameInvalid: "That username is invalid.",
  passwordMismatch: "That does not look like your password.",

  // Answers from the server
  signupCodeWrong: "That code is invalid.",
  resetCodeWrong: "That code is invalid. Your old password still works.",
  // Deliberately the same for a wrong password or an unknown email.
  loginWrong: "Invalid credentials.",
  resetNotice: (email: string) => `If ${email} is registered, we emailed it a 6-digit code.`,

  // Descriptions under the headings
  resetRequestHelp: "Enter your email and we will send you a code to reset your password.",
  codeSent: (email: string) => `We emailed a 6-digit code to ${email}.`,
  resetCodeAccepted: "Code accepted. Choose your new password.",
  usernameHelp: "It is how everyone in a Room sees you, and it is permanent.",
  usernameRules: "3–30 characters of letters, numbers, dot, hyphen or underscore.",
  usernameAvailable: (username: string) => `“${username}” is available.`,
  usernameTaken: (username: string) => `“${username}” is already taken.`,
};
