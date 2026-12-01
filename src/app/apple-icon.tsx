import { ImageResponse } from 'next/og';

export const size = {
  width: 180,
  height: 180
};

export const contentType = 'image/png';

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#111310',
          border: '10px solid #151412',
          position: 'relative'
        }}
      >
        <div
          style={{
            position: 'absolute',
            top: 18,
            right: 18,
            width: 16,
            height: 16,
            backgroundColor: '#64e37a'
          }}
        />
        <svg
          width="110"
          height="110"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path
            d="M12 2L4 5.5V11C4 16 7.4 20.4 12 22C16.6 20.4 20 16 20 11V5.5L12 2Z"
            stroke="#F2AE2E"
            strokeWidth="2.2"
          />
          <line x1="12" y1="8" x2="12" y2="13" stroke="#F2AE2E" strokeWidth="2.2" />
          <rect x="10.9" y="15.2" width="2.2" height="2.2" fill="#F2AE2E" />
        </svg>
      </div>
    ),
    { ...size }
  );
}
