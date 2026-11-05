// 📁 frontend/src/components/BrandLogo.jsx
// EduAssess logo (Graduation Cap Checklist) — ginagamit sa sidebar brand ng bawat layout.
// Ang file ay nasa public/eduassess-logo.svg (pareho ring ginagamit ng favicon at PDF export).
export const LOGO_URL = '/eduassess-logo.svg';

export default function BrandLogo({ className = '', size }) {
  return (
    <div className={`brand-logo ${className}`.trim()} style={size ? { width: size, height: size } : undefined}>
      <img src={LOGO_URL} alt="EduAssess" width="64" height="64" draggable="false" />
    </div>
  );
}
