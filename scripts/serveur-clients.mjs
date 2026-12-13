// Serveur de fichiers des deux clients (D-015) : sert clients/ sur le port 8081, sur toutes
// les interfaces réseau, pour que le téléphone puisse ouvrir les pages. Node 22 ou plus. Il ne
// fait que livrer des fichiers : le code des clients s'exécute dans le navigateur et parle
// directement à l'API (port 8080).
//
// QR code d'accès au client mobile (D-018) : affiché dans le terminal, sur la page d'accueil
// et dans le client bureau, il évite de taper l'adresse IP sur le téléphone. Il ne contient
// que l'adresse de la page, jamais de jeton ni d'identifiant.
//
// Lancement :  npm install --prefix scripts   (une fois, pour le QR code)
//              node scripts/serveur-clients.mjs

import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// Seule dépendance de l'outillage (D-018). Facultative : sans « npm install », le serveur
// démarre quand même et affiche seulement les adresses.
const QRCode = await import("qrcode").then((module) => module.default).catch(() => null);

const PORT = Number(process.env.PORT_CLIENTS ?? 8081);
const RACINE = resolve(fileURLToPath(new URL("../clients", import.meta.url)));
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

/** Page d'accueil : liens vers les deux clients, et QR code du client mobile s'il est disponible. */
async function accueil() {
  const qr = (await accesMobile()).filter((a) => a.image).map(({ url, image }) =>
    `<figure><img src="${image}" alt="QR code du client mobile" width="220" height="220">` +
    `<figcaption>${url}</figcaption></figure>`).join("");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Messagerie</title>
<style>body{font-family:system-ui,sans-serif;max-width:28rem;margin:3rem auto;padding:0 1rem}
a{display:block;padding:1rem;margin:.75rem 0;border:1px solid #8884;border-radius:.75rem;
text-decoration:none;color:inherit}figure{margin:1.5rem 0;text-align:center}
img{background:#fff;padding:8px;border-radius:12px}figcaption{font-size:.9rem;opacity:.7}</style>
</head><body><h1>Messagerie</h1>
<a href="/mobile/">Client mobile</a><a href="/desktop/">Client bureau</a>
${qr && `<p>Sur le téléphone (même réseau) : scanner pour ouvrir le client mobile.</p>${qr}`}
</body></html>`;
}

/**
 * Adresse du client mobile pour chaque interface réseau, avec son QR code en image SVG
 * (data URL, affichable par une simple balise img ; image vide sans le paquet qrcode).
 * Recalculé à chaque demande : l'adresse change si l'ordinateur passe d'un Wi-Fi à un
 * partage de connexion.
 */
async function accesMobile() {
  return Promise.all(adressesLocales().map(async (adresse) => {
    const url = `http://${adresse}:${PORT}/mobile/`;
    const svg = QRCode && await QRCode.toString(url, { type: "svg", margin: 1 });
    const image = svg ? `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` : null;
    return { url, image };
  }));
}

createServer(async (requete, reponse) => {
  try {
    const chemin = decodeURIComponent(new URL(requete.url, "http://x").pathname);
    if (chemin === "/") {
      return envoyer(reponse, 200, TYPES[".html"], await accueil());
    }
    // Lu par le client bureau (même origine, donc sans CORS) pour afficher le QR code.
    if (chemin === "/acces-mobile.json") {
      const acces = (await accesMobile()).filter((a) => a.image);
      return envoyer(reponse, 200, "application/json; charset=utf-8", JSON.stringify(acces));
    }
    // Protection contre la sortie du dossier (« /../../etc/passwd ») : le chemin résolu doit
    // rester sous la racine des clients.
    let fichier = normalize(join(RACINE, chemin));
    if (!fichier.startsWith(RACINE + sep)) {
      return envoyer(reponse, 403, "text/plain", "Interdit");
    }
    if ((await stat(fichier)).isDirectory()) {
      if (!chemin.endsWith("/")) {
        reponse.writeHead(301, { Location: chemin + "/" });
        return reponse.end();
      }
      fichier = join(fichier, "index.html");
    }
    const contenu = await readFile(fichier);
    envoyer(reponse, 200, TYPES[extname(fichier)] ?? "application/octet-stream", contenu);
  } catch {
    envoyer(reponse, 404, "text/plain", "Introuvable");
  }
}).listen(PORT, "0.0.0.0", async () => {
  console.log(`Clients servis depuis ${RACINE}`);
  console.log(`  Sur cet ordinateur : http://localhost:${PORT}/desktop/`);
  for (const { url } of await accesMobile()) {
    console.log(`  Sur le téléphone   : ${url}`);
    if (QRCode) console.log(await QRCode.toString(url, { type: "terminal", small: true }));
  }
  if (!QRCode) console.log("  (QR code indisponible : lancer « npm install --prefix scripts » une fois)");
});

function envoyer(reponse, statut, type, corps) {
  // Pas de cache : une page modifiée est immédiatement prise en compte pendant la démo.
  reponse.writeHead(statut, { "Content-Type": type, "Cache-Control": "no-store" });
  reponse.end(corps);
}

function adressesLocales() {
  return Object.values(networkInterfaces())
    .flat()
    // 169.254.x.x : adresse que le système s'attribue faute de réseau, injoignable.
    .filter((i) => i && i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254."))
    .map((i) => i.address);
}
