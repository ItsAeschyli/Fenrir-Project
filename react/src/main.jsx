import { flyTo, getZoom } from "./map/controller.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App.jsx";
import { st } from "./state/store.js";
import { LANG, L } from "./core/i18n.js";
import { PROV_BY_KEY, DISTRICTS_BY_REGION } from "./core/places.js";
import { evalOf, TR_DISTRICTS } from "./core/evaluate.js";
import { validateEvents, validateYear } from "./core/validate.js";

document.documentElement.lang = LANG;
document.title = L("Aiolus: 24 saatlik yerel ve kişisel hava riski", "Aiolus: 24-hour local and personal weather risk");
createRoot(document.getElementById("root")).render(<StrictMode><App /></StrictMode>);

// Testler ve konsoldan inceleme için modelin işlevleri
window.AiolusTest = { evalOf, TR_DISTRICTS, PROV_BY_KEY, DISTRICTS_BY_REGION, validateEvents, validateYear, st, flyTo, getZoom };
