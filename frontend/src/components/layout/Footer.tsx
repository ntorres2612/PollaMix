import Image from "next/image";

const socials = [
  {
    name: "TikTok",
    href: "https://www.tiktok.com/@totalgol6",
    handle: "@totalgol6",
  },
  {
    name: "Instagram",
    href: "https://www.instagram.com/totalgoltech/",
    handle: "totalgoltech",
  },
];

function SocialIcon({ name }: { name: string }) {
  if (name === "TikTok") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-current">
        <path d="M14.5 3c.4 2.4 1.8 4.1 4.1 4.5v2.6c-1.4 0-2.7-.4-4-1.2v6.7c0 3.4-2.7 6.1-6.2 6.1S2.2 19 2.2 15.6c0-3.3 2.6-6 5.9-6.1v2.7c-1.8.1-3.2 1.6-3.2 3.4 0 1.9 1.5 3.4 3.4 3.4s3.4-1.5 3.4-3.4V3h2.8Z" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5 fill-current">
      <path d="M8 3h8a5 5 0 0 1 5 5v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5Zm8 1.8H8A3.2 3.2 0 0 0 4.8 8v8A3.2 3.2 0 0 0 8 19.2h8A3.2 3.2 0 0 0 19.2 16V8A3.2 3.2 0 0 0 16 4.8ZM12 8.2A3.8 3.8 0 1 1 8.2 12 3.8 3.8 0 0 1 12 8.2Zm0 1.7A2.1 2.1 0 1 0 14.1 12 2.1 2.1 0 0 0 12 9.9Zm4.7-3.1a1 1 0 1 1-1 1 1 1 0 0 1 1-1Z" />
    </svg>
  );
}

export default function Footer() {
  return (
    <footer className="mt-16 border-t border-slate-800 py-10">
      <div className="mx-auto flex max-w-7xl flex-col items-center gap-4 px-4 text-center">
        <Image
          src="/logos/torres-tech-solutions.jpg"
          alt="Logotipo de Torres Tech Solutions"
          width={96}
          height={96}
          className="h-20 w-20 rounded-full"
        />
        <p className="text-sm font-semibold text-slate-200">
          Total Gol es una aplicación desarrollada por Torres Tech Solutions.
        </p>
        <nav aria-label="Redes sociales de Total Gol">
          <ul className="flex flex-wrap items-center justify-center gap-3">
            {socials.map((social) => (
              <li key={social.name}>
                <a
                  href={social.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-slate-700 px-4 text-sm font-semibold text-slate-200 transition hover:border-red-500 hover:text-white"
                >
                  <SocialIcon name={social.name} />
                  {social.name}
                  <span className="font-normal text-slate-400">{social.handle}</span>
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <p className="text-sm text-slate-400">
          © 2026 Torres Tech Solutions. Todos los derechos reservados.
        </p>
      </div>
    </footer>
  );
}
