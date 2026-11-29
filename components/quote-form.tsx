"use client";

import { FormEvent, forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { products, type FormProductId } from "../content/site";
import { track, trackAndWait } from "../lib/analytics";

type Product = FormProductId;

type FormState = {
  name: string;
  email: string;
  phone: string;
  province: string;
  city: string;
  product: Product;
  make: string;
  model: string;
  year: string;
  version: string;
  usage: string;
  rooms: string;
  homeSqm: string;
  occupancy: string;
  constructionMaterial: string;
  activity: string;
  wheelSize: string;
  bikeMaterial: string;
  insuredAmount: string;
  monthlyRent: string;
  contractDuration: string;
  privacyAccepted: boolean;
};

const landingProducts = products.map((product) => ({
  id: product.formId,
  title: product.landingTitle
}));

const provinces = [
  "Buenos Aires", "CABA", "Catamarca", "Chaco", "Chubut", "Córdoba", "Corrientes",
  "Entre Ríos", "Formosa", "Jujuy", "La Pampa", "La Rioja", "Mendoza", "Misiones",
  "Neuquén", "Río Negro", "Salta", "San Juan", "San Luis", "Santa Cruz", "Santa Fe",
  "Santiago del Estero", "Tierra del Fuego", "Tucumán"
] as const;

const initialForm: FormState = {
  name: "", email: "", phone: "", province: "", city: "", product: "auto", make: "", model: "", year: "",
  version: "", usage: "", rooms: "", homeSqm: "", occupancy: "", constructionMaterial: "", activity: "", wheelSize: "",
  bikeMaterial: "", insuredAmount: "", monthlyRent: "", contractDuration: "", privacyAccepted: false
};

const emptyRiskFields = {
  make: "", model: "", year: "", version: "", usage: "", rooms: "", homeSqm: "", occupancy: "",
  constructionMaterial: "", activity: "", wheelSize: "", bikeMaterial: "",
  insuredAmount: "", monthlyRent: "", contractDuration: ""
};

export type QuoteFormHandle = {
  selectProduct: (product: Product) => void;
};

type QuoteFormProps = { embedded?: boolean };

export const QuoteForm = forwardRef<QuoteFormHandle, QuoteFormProps>(function QuoteForm({ embedded = false }, ref) {
  const [form, setForm] = useState<FormState>(initialForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [formStep, setFormStep] = useState<1 | 2>(1);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});


  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const p = params.get("producto");
    if (p && ["auto", "moto", "hogar", "consorcio", "bicicleta", "bicicletas", "caucion_alquiler"].includes(p)) {
      const normalized = (p === "bicicletas" ? "bicicleta" : p) as Product;
      setForm((current) => ({ ...current, product: normalized }));
    }
  }, []);

  function selectProduct(product: Product) {
    setForm((current) => ({ ...current, product, ...emptyRiskFields }));
    setFieldErrors({});
    setError("");
    track("insurance_product_select", { insurance_product: product });
  }

  function chooseProduct(product: Product) {
    selectProduct(product);
    document.getElementById("cotizar")?.scrollIntoView({ behavior: "smooth" });
  }

  useImperativeHandle(ref, () => ({
    selectProduct: chooseProduct
  }));

  function updateRiskField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setError("");
    setFieldErrors((current) => {
      const next = { ...current };
      delete next[String(key)];
      if (form.product === "hogar" && (key === "homeSqm" || key === "rooms") && String(value).trim()) {
        delete next.homeSqm;
      }
      return next;
    });
  }

  function validateRiskStep(): boolean {
    const errors: Record<string, string> = {};
    const required = form.product === "auto" || form.product === "moto"
      ? ["make", "model", "year"]
      : form.product === "hogar" ? ["occupancy"]
      : form.product === "consorcio" ? ["homeSqm", "constructionMaterial", "activity"]
      : form.product === "bicicleta" ? ["make", "model", "year", "wheelSize", "bikeMaterial", "insuredAmount"]
      : ["monthlyRent", "contractDuration"];
    for (const key of required) {
      if (!String(form[key as keyof FormState] ?? "").trim()) errors[key] = "Completá este dato para continuar.";
    }
    if (form.product === "hogar" && !form.homeSqm.trim() && !form.rooms.trim()) {
      errors.homeSqm = "Completá al menos uno de los dos datos.";
    }
    if (["auto", "moto", "bicicleta"].includes(form.product) && form.year.trim()) {
      const year = Number(form.year);
      if (!Number.isInteger(year) || year < 1900 || year > new Date().getFullYear() + 1) errors.year = "Ingresá un año válido.";
    }
    for (const key of ["homeSqm", "insuredAmount", "monthlyRent"] as const) {
      const value = form[key].trim();
      if (value && (!Number.isFinite(Number(value)) || Number(value) <= 0)) {
        errors[key] = "Ingresá un valor mayor a cero.";
      }
    }
    if (form.rooms.trim() && (!Number.isInteger(Number(form.rooms)) || Number(form.rooms) < 1 || Number(form.rooms) > 30)) {
      errors.rooms = "Indicá entre 1 y 30 ambientes.";
    }
    if (form.contractDuration.trim() && (!Number.isInteger(Number(form.contractDuration)) || Number(form.contractDuration) < 1 || Number(form.contractDuration) > 120)) {
      errors.contractDuration = "Indicá una duración de 1 a 120 meses.";
    }
    setFieldErrors(errors);
    const firstInvalid = Object.keys(errors)[0];
    if (firstInvalid) {
      const productFieldIds: Record<string, string> = {
        make: form.product + "-make", model: form.product + "-model", year: form.product + "-year",
        homeSqm: form.product + "-homeSqm", rooms: "hogar-rooms",
        occupancy: "hogar-occupancy", constructionMaterial: "consorcio-constructionMaterial",
        activity: "consorcio-activity", wheelSize: "bicicleta-wheelSize",
        bikeMaterial: "bicicleta-bikeMaterial", insuredAmount: "bicicleta-insuredAmount",
        monthlyRent: "caucion-monthlyRent", contractDuration: "caucion-contractDuration"
      };
      const id = productFieldIds[firstInvalid] || firstInvalid;
      window.setTimeout(() => document.getElementById(id)?.focus(), 0);
    }
    return Object.keys(errors).length === 0;
  }

  function goToStep2() {
    setError("");
    if (!validateRiskStep()) {
      setError("Revisá los datos del riesgo para continuar.");
      return;
    }
    setFormStep(2);
    window.setTimeout(() => document.getElementById("quote-form-title")?.focus(), 0);
    track("form_step", { form_step: "2", insurance_product: form.product });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSuccess("");
    if (formStep === 1) {
      goToStep2();
      return;
    }
    const contactErrors: Record<string, string> = {};
    if (!form.name.trim() || form.name.trim().split(/\s+/).length < 2) contactErrors.name = "Ingresá nombre y apellido.";
    if (!form.province.trim()) contactErrors.province = "Indicá la provincia.";
    if (!form.city.trim()) contactErrors.city = "Indicá la localidad o departamento.";
    const digits = form.phone.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) contactErrors.phone = "Ingresá un WhatsApp válido (8 a 15 dígitos).";
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) contactErrors.email = "Ingresá un email válido.";
    if (Object.keys(contactErrors).length) {
      setFieldErrors(contactErrors);
      setError("Revisá tus datos de contacto para continuar.");
      const firstInvalid = Object.keys(contactErrors)[0];
      window.setTimeout(() => document.getElementById(firstInvalid)?.focus(), 0);
      return;
    }
    if (!event.currentTarget.checkValidity()) {
      event.currentTarget.reportValidity();
      return;
    }
    if (!form.privacyAccepted) {
      setFieldErrors((prev) => ({ ...prev, privacy: "Confirmá la política de privacidad." }));
      setError("Leé la información de privacidad y confirmá para continuar.");
      window.setTimeout(() => document.getElementById("privacyAccepted")?.focus(), 0);
      return;
    }
    setFieldErrors({});
    setBusy(true);
    track("form_submit", { insurance_product: form.product });
    try {
      const honeypot = new FormData(event.currentTarget).get("website");
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          website: typeof honeypot === "string" ? honeypot : "",
          name: form.name,
          email: form.email.trim(),
          phone: form.phone.replace(/\D/g, ""),
          province: form.province.trim(),
          city: form.city.trim(),
          privacyAccepted: form.privacyAccepted,
          product: form.product,
          details:
            form.product === "auto" || form.product === "moto"
              ? { make: form.make, model: form.model, year: form.year, version: form.version, usage: form.usage }
              : form.product === "hogar"
                ? { homeSqm: form.homeSqm, rooms: form.rooms, occupancy: form.occupancy }
                : form.product === "consorcio"
                  ? {
                      homeSqm: form.homeSqm,
                      constructionMaterial: form.constructionMaterial,
                      activity: form.activity
                    }
                  : form.product === "bicicleta"
                    ? {
                        make: form.make,
                        model: form.model,
                        year: form.year,
                        wheelSize: form.wheelSize,
                        bikeMaterial: form.bikeMaterial,
                        insuredAmount: form.insuredAmount
                      }
                    : form.product === "caucion_alquiler"
                      ? { monthlyRent: form.monthlyRent, contractDuration: form.contractDuration }
                      : {},
          attribution: (() => {
            const params = new URLSearchParams(window.location.search);
            const entries: Record<string, string> = {};
            for (const key of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "gclid", "fbclid"]) {
              entries[key] = params.get(key) || "";
            }
            try {
              entries.page_url = window.location.origin + window.location.pathname;
            } catch {
            }
            try {
              const cookies = document.cookie.split(";").map((c) => c.trim());
              for (const name of ["_fbp", "_fbc"]) {
                const found = cookies.find((c) => c.startsWith(name + "="));
                if (found) entries[name] = decodeURIComponent(found.slice(name.length + 1));
              }
            } catch {
            }
            return entries;
          })()
        })
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.fieldErrors && typeof data.fieldErrors === "object") {
          const mapped: Record<string, string> = {};
          for (const [key, message] of Object.entries(data.fieldErrors as Record<string, string>)) {
            const short = key.includes(".") ? key.split(".").pop()! : key;
            mapped[short] = message;
          }
          setFieldErrors(mapped);
        }
        throw new Error(data.error || "No pudimos registrar tu solicitud. Intentá nuevamente.");
      }
      const delivered = data.status === "sent";
      if (delivered) {
        track("generate_lead", { insurance_product: form.product, event_id: data.requestId || "" });
      } else {
        track("lead_submission_pending", { insurance_product: form.product, lead_status: data.status || "pending" });
      }
      const confirmationMessage = delivered
        ? "Tu solicitud quedó registrada correctamente."
        : data.status === "needs_review"
          ? "Recibimos tu solicitud. Estamos revisando su registro y te contactaremos; no hace falta enviarla nuevamente."
          : "Recibimos tu solicitud y estamos procesando su registro. No hace falta enviarla nuevamente.";
      const number = process.env.NEXT_PUBLIC_WHATSAPP_BUSINESS_NUMBER;
      if (!number) {
        setSuccess(confirmationMessage + " En breve te vamos a contactar para continuar con la cotización.");
        return;
      }
      setSuccess(confirmationMessage + " Ahora podés continuar por WhatsApp.");
      const productLabels: Record<Product, string> = { auto: "Auto", moto: "Moto", hogar: "Hogar", consorcio: "Consorcio", bicicleta: "Bicicleta", caucion_alquiler: "Caución alquiler" };
      const label = productLabels[form.product] || landingProducts.find((item) => item.id === form.product)?.title || form.product;
      const detailLabels: Record<string, string> = {
        make: "Marca",
        model: "Modelo",
        year: "Año",
        version: "Versión o tipo",
        usage: "Uso",
        rooms: "Ambientes",
        homeSqm: "Superficie cubierta (m²)",
        province: "Provincia",
        city: "Localidad",
        occupancy: "Tipo de vivienda",
        constructionMaterial: "Material de construcción",
        activity: "Actividad",
        wheelSize: "Rodado",
        bikeMaterial: "Material de la bicicleta",
        insuredAmount: "Suma asegurada (ARS)",
        monthlyRent: "Alquiler mensual (ARS)",
        contractDuration: "Duración del contrato (meses)"
      };
      const detailsByProduct =
        form.product === "auto" || form.product === "moto"
          ? { make: form.make, model: form.model, year: form.year, version: form.version, usage: form.usage }
          : form.product === "hogar"
            ? { homeSqm: form.homeSqm, rooms: form.rooms, occupancy: form.occupancy }
            : form.product === "consorcio"
              ? {
                  homeSqm: form.homeSqm,
                  constructionMaterial: form.constructionMaterial,
                  activity: form.activity
                }
              : form.product === "bicicleta"
                ? {
                    make: form.make,
                    model: form.model,
                    year: form.year,
                    wheelSize: form.wheelSize,
                    bikeMaterial: form.bikeMaterial,
                    insuredAmount: form.insuredAmount
                  }
                : form.product === "caucion_alquiler"
                  ? { monthlyRent: form.monthlyRent, contractDuration: form.contractDuration }
                  : {};
      const detailLines = Object.entries(detailsByProduct)
        .filter(([, value]) => String(value ?? "").trim() !== "")
        .map(([key, value]) => `• ${detailLabels[key] || key}: ${value}`);
      const messageLines = [
        "Hola Agustín, completé el formulario de " + label + ".",
        `Provincia: ${form.province}`,
        `Localidad: ${form.city}`,
        ...(detailLines.length ? detailLines : ["Resumen del riesgo: pendiente de ampliar."]),
        "Quedo atento a tu cotización. Gracias!"
      ];
      const message = encodeURIComponent(messageLines.join("\n"));
      await trackAndWait("whatsapp_click", { insurance_product: form.product });
      window.location.href = `https://wa.me/${number.replace(/[^0-9]/g, "")}?text=${message}`;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ocurrió un error inesperado. Intentá nuevamente.");
    } finally {
      setBusy(false);
    }
  }

  return (
        <section className={embedded ? "quote-hero" : "section section-soft"} id="cotizar"><div className={embedded ? "quote-hero-inner" : "container quote-layout"}>
{!embedded && (
          <aside className="quote-aside">
            <span className="eyebrow">Solicitud de cotización</span>
            <h2>Empecemos por lo importante.</h2>
            <p>Completá los datos solicitados para registrar tu consulta. El asesor confirmará los pasos siguientes y las alternativas disponibles.</p>
            <ul>
              <li>Datos iniciales, sin documentación innecesaria.</li>
              <li>Producto identificado desde el inicio.</li>
              <li>Seguimiento comercial de tu solicitud.</li>
            </ul>
            <div className="quote-trust">
              <p><strong>Agustín Montes</strong> · Productor Asesor de Seguros</p>
              <p>Atención en Mendoza · Respuesta habitual en el día hábil</p>
              <p className="quote-trust-note">La cotización es personalizada: no hay precio automático en el sitio.</p>
            </div>
          </aside>
          )}

          <div className={embedded ? "quote-card quote-card-embedded" : "quote-card"}>
            <span className="eyebrow">Formulario de cotización</span>
            <h2 id="quote-form-title" tabIndex={-1}>{formStep === 1 ? "¿Qué necesitás asegurar?" : "¿Cómo te contactamos?"}</h2>
            <ol className="form-stepper" aria-label="Progreso del formulario">
              <li>
                <span
                  className={formStep === 1 ? "step-pill is-active" : "step-pill is-done"}
                  aria-current={formStep === 1 ? "step" : undefined}
                  aria-label={formStep === 2 ? "1. Tu seguro, completado" : undefined}
                >
                  1. Tu seguro
                </span>
              </li>
              <li className="step-pill-sep" aria-hidden="true">→</li>
              <li>
                <span className={formStep === 2 ? "step-pill is-active" : "step-pill"} aria-current={formStep === 2 ? "step" : undefined}>
                  2. Tus datos
                </span>
              </li>
            </ol>
            {formStep === 2 && <p className="help">El asesor revisará tu solicitud y te contactará para continuar.</p>}
            {error && <div className="form-error" role="alert">{error}</div>}
            {success && <div className="form-success" role="status">{success}</div>}
            <form onSubmit={submit} noValidate>
              <div className="honeypot-field" aria-hidden="true"><input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" /></div>

              {formStep === 2 && (
              <fieldset className="form-grid">
                <legend className="sr-only">Paso 2: tus datos de contacto y ubicación</legend>
                <div className={"field" + (fieldErrors.name ? " has-error" : "")}>
                  <label htmlFor="name">Nombre y apellido *</label>
                  <input id="name" name="name" required autoComplete="name" minLength={2} maxLength={100} value={form.name} onChange={(e) => { setForm({ ...form, name: e.target.value }); setFieldErrors((prev) => { const n = { ...prev }; delete n.name; return n; }); }} aria-invalid={!!fieldErrors.name} aria-describedby={fieldErrors.name ? "err-name" : undefined} />
                  {fieldErrors.name && <span className="field-error" id="err-name">{fieldErrors.name}</span>}
                </div>
                <div className={"field" + (fieldErrors.province ? " has-error" : "")}>
                  <label htmlFor="province">Provincia *</label>
                  <select id="province" name="province" required autoComplete="address-level1" value={form.province} onChange={(e) => { setForm({ ...form, province: e.target.value }); setFieldErrors((prev) => { const n = { ...prev }; delete n.province; return n; }); }} aria-invalid={!!fieldErrors.province} aria-describedby={fieldErrors.province ? "err-province" : undefined}>
                    <option value="">Seleccioná tu provincia</option>
                    {provinces.map((province) => <option key={province} value={province}>{province}</option>)}
                  </select>
                  {fieldErrors.province && <span className="field-error" id="err-province">{fieldErrors.province}</span>}
                </div>
                <div className={"field" + (fieldErrors.city ? " has-error" : "")}>
                  <label htmlFor="city">Localidad o departamento *</label>
                  <input id="city" name="city" required autoComplete="address-level2" maxLength={100} value={form.city} onChange={(e) => { setForm({ ...form, city: e.target.value }); setFieldErrors((prev) => { const n = { ...prev }; delete n.city; return n; }); }} aria-invalid={!!fieldErrors.city} aria-describedby={fieldErrors.city ? "err-city" : undefined} />
                  {fieldErrors.city && <span className="field-error" id="err-city">{fieldErrors.city}</span>}
                </div>
                <div className={"field" + (fieldErrors.phone ? " has-error" : "")}>
                  <label htmlFor="phone">WhatsApp *</label>
                  <input id="phone" name="phone" type="tel" required autoComplete="tel" inputMode="tel" minLength={8} maxLength={30} placeholder="Ej. 261 555 1234" value={form.phone} onChange={(e) => { setForm({ ...form, phone: e.target.value }); setFieldErrors((prev) => { const n = { ...prev }; delete n.phone; return n; }); }} aria-invalid={!!fieldErrors.phone} aria-describedby={fieldErrors.phone ? "err-phone" : undefined} />
                  {fieldErrors.phone && <span className="field-error" id="err-phone">{fieldErrors.phone}</span>}
                </div>
                <div className={"field field-full" + (fieldErrors.email ? " has-error" : "")}>
                  <label htmlFor="email">Email (opcional)</label>
                  <input id="email" name="email" type="email" inputMode="email" autoComplete="email" maxLength={254} value={form.email} onChange={(e) => { setForm({ ...form, email: e.target.value }); setFieldErrors((prev) => { const n = { ...prev }; delete n.email; return n; }); }} aria-invalid={!!fieldErrors.email} aria-describedby={fieldErrors.email ? "err-email" : undefined} />
                  {fieldErrors.email && <span className="field-error" id="err-email">{fieldErrors.email}</span>}
                </div>
                <div className={"field field-full" + (fieldErrors.privacy ? " has-error" : "")}>
                  <label className="consent-row">
                    <input id="privacyAccepted" name="privacyAccepted" type="checkbox" checked={form.privacyAccepted} onChange={(e) => { setForm({ ...form, privacyAccepted: e.target.checked }); setFieldErrors((prev) => { const n = { ...prev }; delete n.privacy; return n; }); }} aria-invalid={!!fieldErrors.privacy} aria-describedby={fieldErrors.privacy ? "err-privacy" : undefined} required />
                    <span>Leí la <a href="/privacidad" target="_blank" rel="noreferrer">política de privacidad</a> y solicito que utilicen estos datos para gestionar mi cotización.</span>
                  </label>
                  {fieldErrors.privacy && <span className="field-error" id="err-privacy" role="alert">{fieldErrors.privacy}</span>}
                </div>
              </fieldset>
              )}

              {formStep === 1 && (
              <fieldset className="form-grid">
                <legend className="sr-only">Paso 1: datos del riesgo</legend>
                <div className="field field-full">
                  <label htmlFor="product">Tipo de seguro *</label>
                  <select id="product" value={form.product} onChange={(e) => selectProduct(e.target.value as Product)}>
                    {landingProducts.map((p) => <option value={p.id} key={p.id}>{p.title}</option>)}
                  </select>
                </div>
                {(form.product === "auto" || form.product === "moto") && <>
                  <div className={"field" + (fieldErrors.make ? " has-error" : "")}>
                    <label htmlFor={`${form.product}-make`}>Marca *</label>
                    <input id={`${form.product}-make`} name="make" required maxLength={80} value={form.make} onChange={(e) => updateRiskField("make", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.make} aria-describedby={fieldErrors.make ? `err-${form.product}-make` : undefined} />
                    {fieldErrors.make && <span className="field-error" id={`err-${form.product}-make`}>{fieldErrors.make}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.model ? " has-error" : "")}>
                    <label htmlFor={`${form.product}-model`}>Modelo *</label>
                    <input id={`${form.product}-model`} name="model" required maxLength={80} value={form.model} onChange={(e) => updateRiskField("model", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.model} aria-describedby={fieldErrors.model ? `err-${form.product}-model` : undefined} />
                    {fieldErrors.model && <span className="field-error" id={`err-${form.product}-model`}>{fieldErrors.model}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.year ? " has-error" : "")}>
                    <label htmlFor={`${form.product}-year`}>Año *</label>
                    <input id={`${form.product}-year`} name="year" required type="number" inputMode="numeric" min="1900" max={new Date().getFullYear()+1} value={form.year} onChange={(e) => updateRiskField("year", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.year} aria-describedby={fieldErrors.year ? `err-${form.product}-year` : undefined} />
                    {fieldErrors.year && <span className="field-error" id={`err-${form.product}-year`}>{fieldErrors.year}</span>}
                  </div>
                  <div className="field">
                    <label htmlFor={form.product + "-version"}>Versión o tipo (opcional)</label>
                    <input id={form.product + "-version"} name="version" maxLength={100} value={form.version} onChange={(e) => updateRiskField("version", e.target.value)} />
                  </div>
                </>}
                {form.product === "moto" && <div className="field"><label htmlFor="moto-usage">Uso (opcional)</label><select id="moto-usage" name="usage" value={form.usage} onChange={(e) => updateRiskField("usage", e.target.value)}><option value="">Seleccioná una opción</option><option value="particular">Particular</option><option value="comercial">Comercial</option></select></div>}
                {form.product === "hogar" && <>
                  <p className="field-hint field-full" id="hogar-size-hint">Completá metros aproximados o cantidad de ambientes. Con uno de los dos alcanza.</p>
                  <div className={"field" + (fieldErrors.homeSqm ? " has-error" : "")}>
                    <label htmlFor="hogar-homeSqm">Metros aproximados</label>
                    <input id="hogar-homeSqm" name="homeSqm" type="number" inputMode="numeric" min="1" step="1" value={form.homeSqm} onChange={(e) => updateRiskField("homeSqm", e.target.value)} aria-invalid={!!fieldErrors.homeSqm} aria-describedby={["hogar-size-hint", fieldErrors.homeSqm ? "err-hogar-homeSqm" : ""].filter(Boolean).join(" ")} />
                    {fieldErrors.homeSqm && <span className="field-error" id="err-hogar-homeSqm">{fieldErrors.homeSqm}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.rooms ? " has-error" : "")}>
                    <label htmlFor="hogar-rooms">Ambientes</label>
                    <input id="hogar-rooms" name="rooms" type="number" inputMode="numeric" min="1" max="30" value={form.rooms} onChange={(e) => updateRiskField("rooms", e.target.value)} aria-invalid={!!fieldErrors.rooms || (!!fieldErrors.homeSqm && !form.homeSqm.trim() && !form.rooms.trim())} aria-describedby={fieldErrors.rooms ? "err-hogar-rooms" : fieldErrors.homeSqm ? "err-hogar-homeSqm" : "hogar-size-hint"} />
                    {fieldErrors.rooms && <span className="field-error" id="err-hogar-rooms">{fieldErrors.rooms}</span>}
                  </div>
                  <div className={"field field-full" + (fieldErrors.occupancy ? " has-error" : "")}>
                    <label htmlFor="hogar-occupancy">La vivienda es *</label>
                    <select id="hogar-occupancy" name="occupancy" required value={form.occupancy} onChange={(e) => updateRiskField("occupancy", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.occupancy} aria-describedby={fieldErrors.occupancy ? "err-hogar-occupancy" : undefined}><option value="">Seleccioná una opción</option><option value="propia">Propia</option><option value="alquiler">Alquiler</option></select>
                    {fieldErrors.occupancy && <span className="field-error" id="err-hogar-occupancy">{fieldErrors.occupancy}</span>}
                  </div>
                </>}
                {form.product === "consorcio" && <>
                  <div className={"field" + (fieldErrors.homeSqm ? " has-error" : "")}>
                    <label htmlFor="consorcio-homeSqm">Metros aproximados *</label>
                    <input id="consorcio-homeSqm" name="homeSqm" required type="number" inputMode="numeric" min="1" step="1" value={form.homeSqm} onChange={(e) => updateRiskField("homeSqm", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.homeSqm} aria-describedby={fieldErrors.homeSqm ? "err-consorcio-homeSqm" : undefined} />
                    {fieldErrors.homeSqm && <span className="field-error" id="err-consorcio-homeSqm">{fieldErrors.homeSqm}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.constructionMaterial ? " has-error" : "")}>
                    <label htmlFor="consorcio-constructionMaterial">Material de construcción *</label>
                    <input id="consorcio-constructionMaterial" name="constructionMaterial" required maxLength={100} value={form.constructionMaterial} onChange={(e) => updateRiskField("constructionMaterial", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.constructionMaterial} aria-describedby={fieldErrors.constructionMaterial ? "err-consorcio-constructionMaterial" : undefined} />
                    {fieldErrors.constructionMaterial && <span className="field-error" id="err-consorcio-constructionMaterial">{fieldErrors.constructionMaterial}</span>}
                  </div>
                  <div className={"field field-full" + (fieldErrors.activity ? " has-error" : "")}>
                    <label htmlFor="consorcio-activity">Actividad principal *</label>
                    <input id="consorcio-activity" name="activity" required maxLength={120} placeholder="Ej. Edificio residencial" value={form.activity} onChange={(e) => updateRiskField("activity", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.activity} aria-describedby={fieldErrors.activity ? "err-consorcio-activity" : undefined} />
                    {fieldErrors.activity && <span className="field-error" id="err-consorcio-activity">{fieldErrors.activity}</span>}
                  </div>
                </>}
                {form.product === "bicicleta" && <>
                  <div className={"field" + (fieldErrors.make ? " has-error" : "")}>
                    <label htmlFor="bicicleta-make">Marca *</label>
                    <input id="bicicleta-make" name="make" required maxLength={80} value={form.make} onChange={(e) => updateRiskField("make", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.make} aria-describedby={fieldErrors.make ? "err-bicicleta-make" : undefined} />
                    {fieldErrors.make && <span className="field-error" id="err-bicicleta-make">{fieldErrors.make}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.model ? " has-error" : "")}>
                    <label htmlFor="bicicleta-model">Modelo *</label>
                    <input id="bicicleta-model" name="model" required maxLength={80} value={form.model} onChange={(e) => updateRiskField("model", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.model} aria-describedby={fieldErrors.model ? "err-bicicleta-model" : undefined} />
                    {fieldErrors.model && <span className="field-error" id="err-bicicleta-model">{fieldErrors.model}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.year ? " has-error" : "")}>
                    <label htmlFor="bicicleta-year">Año *</label>
                    <input id="bicicleta-year" name="year" required type="number" inputMode="numeric" min="1900" max={new Date().getFullYear()+1} value={form.year} onChange={(e) => updateRiskField("year", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.year} aria-describedby={fieldErrors.year ? "err-bicicleta-year" : undefined} />
                    {fieldErrors.year && <span className="field-error" id="err-bicicleta-year">{fieldErrors.year}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.wheelSize ? " has-error" : "")}>
                    <label htmlFor="bicicleta-wheelSize">Rodado *</label>
                    <input id="bicicleta-wheelSize" name="wheelSize" required maxLength={30} placeholder="Ej. 29”" value={form.wheelSize} onChange={(e) => updateRiskField("wheelSize", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.wheelSize} aria-describedby={fieldErrors.wheelSize ? "err-bicicleta-wheelSize" : undefined} />
                    {fieldErrors.wheelSize && <span className="field-error" id="err-bicicleta-wheelSize">{fieldErrors.wheelSize}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.bikeMaterial ? " has-error" : "")}>
                    <label htmlFor="bicicleta-bikeMaterial">Material *</label>
                    <input id="bicicleta-bikeMaterial" name="bikeMaterial" required maxLength={80} placeholder="Ej. Aluminio" value={form.bikeMaterial} onChange={(e) => updateRiskField("bikeMaterial", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.bikeMaterial} aria-describedby={fieldErrors.bikeMaterial ? "err-bicicleta-bikeMaterial" : undefined} />
                    {fieldErrors.bikeMaterial && <span className="field-error" id="err-bicicleta-bikeMaterial">{fieldErrors.bikeMaterial}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.insuredAmount ? " has-error" : "")}>
                    <label htmlFor="bicicleta-insuredAmount">Suma asegurada (ARS) *</label>
                    <input id="bicicleta-insuredAmount" name="insuredAmount" required type="number" inputMode="decimal" min="1" step="0.01" placeholder="Ej. 850000" value={form.insuredAmount} onChange={(e) => updateRiskField("insuredAmount", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.insuredAmount} aria-describedby={fieldErrors.insuredAmount ? "err-bicicleta-insuredAmount" : undefined} />
                    {fieldErrors.insuredAmount && <span className="field-error" id="err-bicicleta-insuredAmount">{fieldErrors.insuredAmount}</span>}
                  </div>
                </>}
                {form.product === "caucion_alquiler" && <>
                  <div className={"field" + (fieldErrors.monthlyRent ? " has-error" : "")}>
                    <label htmlFor="caucion-monthlyRent">Alquiler mensual (ARS) *</label>
                    <input id="caucion-monthlyRent" name="monthlyRent" required type="number" inputMode="decimal" min="1" step="0.01" placeholder="Ej. 350000" value={form.monthlyRent} onChange={(e) => updateRiskField("monthlyRent", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.monthlyRent} aria-describedby={fieldErrors.monthlyRent ? "err-caucion-monthlyRent" : undefined} />
                    {fieldErrors.monthlyRent && <span className="field-error" id="err-caucion-monthlyRent">{fieldErrors.monthlyRent}</span>}
                  </div>
                  <div className={"field" + (fieldErrors.contractDuration ? " has-error" : "")}>
                    <label htmlFor="caucion-contractDuration">Duración del contrato (meses) *</label>
                    <input id="caucion-contractDuration" name="contractDuration" required type="number" inputMode="numeric" min="1" max="120" step="1" placeholder="Ej. 24" value={form.contractDuration} onChange={(e) => updateRiskField("contractDuration", e.target.value)} aria-required="true" aria-invalid={!!fieldErrors.contractDuration} aria-describedby={fieldErrors.contractDuration ? "err-caucion-contractDuration" : undefined} />
                    {fieldErrors.contractDuration && <span className="field-error" id="err-caucion-contractDuration">{fieldErrors.contractDuration}</span>}
                  </div>
                </>}
              </fieldset>
              )}

              <div className="form-actions">
                {formStep === 2 && <button type="button" className="button-secondary" onClick={() => { setFormStep(1); setError(""); window.setTimeout(() => document.getElementById("quote-form-title")?.focus(), 0); }}>Volver a tu seguro</button>}
                {formStep === 1 ? (
                  <button className="button button-wide" type="submit">Continuar con mis datos <span aria-hidden="true">→</span></button>
                ) : (
                  <button className="button button-wide" type="submit" disabled={busy}>{busy ? "Enviando solicitud…" : "Enviar solicitud"} <span aria-hidden="true">→</span></button>
                )}
              </div>
            </form>
          </div>
        </div></section>

  );
});
