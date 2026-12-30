// Render the shared Rivixa logo and wordmark on the login screen and sidebar.
import Image from "next/image";

// The outer image has one accessible name. Its individual graphics are decorative.
export function Brand() {
  return (
    <div className="brand" role="img" aria-label="Rivixa Lifesciences Pvt Ltd">
      <Image src="/rivixa.svg" width={50} height={50} alt="" unoptimized />
      <svg viewBox="160 915 720 306" aria-hidden="true">
        <g fill="#002366" fillRule="evenodd">
          <path d="M164 1110V920h76q66 0 66 62 0 41-45 53l55 75h-40l-72-98h34q34 0 34-31 0-31-34-31h-40v160Z"/>
          <circle cx="355" cy="938" r="19"/><circle cx="568" cy="938" r="19"/>
          <path d="M339 976h32v134h-32ZM394 976h34l34 95 34-95h33l-50 134h-35ZM552 976h32v134h-32ZM611 976h36l28 42 29-42h34l-45 66 48 68h-36l-31-45-30 45h-35l47-68ZM763 983q19-11 48-11 55 0 55 50v88h-26l-4-16q-13 19-41 19-43 0-43-42 0-51 82-40v-7q0-44-71-14ZM834 1053q-50-9-50 17 0 18 20 18 18 0 30-15Z"/>
        </g>
        <text x="160" y="1208" fill="#00583e" fontSize="82" fontWeight="520" textLength="714" lengthAdjust="spacingAndGlyphs">Lifesciences Pvt Ltd</text>
      </svg>
    </div>
  );
}
