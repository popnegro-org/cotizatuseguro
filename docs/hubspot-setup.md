# Configuración de HubSpot

## Credencial y variables de entorno

Configurar `HUBSPOT_ACCESS_TOKEN` como variable privada en Vercel para Preview y Production según corresponda. Nunca usar el prefijo `NEXT_PUBLIC_`, commitear el token ni pegarlo en logs.

Para una integración nueva de servidor a servidor dentro de una sola cuenta HubSpot, utilizar preferentemente una **Service Key** con los permisos mínimos indicados abajo. HubSpot recomienda Service Keys para integraciones internas ligeras; las Private Apps heredadas pasan a estado no soportado en septiembre de 2027. Si se mantiene una aplicación existente, revisar su arquitectura y planificar su migración antes de esa fecha. La credencial se envía como `Authorization: Bearer <token>`; el nombre de variable `HUBSPOT_ACCESS_TOKEN` se conserva para no cambiar la configuración de despliegue.

### Scopes requeridos

Para el flujo de entrega y recuperación de leads:

- `crm.objects.contacts.write`: crear contactos mediante `POST /crm/objects/2026-09/contacts`.
- `crm.objects.contacts.read`: reconciliar entregas cuyo resultado anterior pudo perderse, mediante `POST /crm/objects/2026-09/contacts/search`.

Para aprovisionar y verificar las 11 propiedades personalizadas:

- `crm.schemas.contacts.read`: leer grupos y propiedades.
- `crm.schemas.contacts.write`: crear el grupo o las propiedades que falten y ampliar de forma aditiva las opciones de `insurance_product`.

**Los cuatro scopes son necesarios para ejecutar tanto el flujo de leads como el script de aprovisionamiento.** No se requieren permisos de borrado ni archivado. Si falta el permiso de lectura de contactos, HubSpot puede responder HTTP 403 durante la reconciliación y la solicitud permanecerá en `pending` por seguridad: la aplicación no repetirá una creación cuando no pueda descartar que el contacto ya exista.

## Versionado de API

El cliente centraliza la versión en `lib/hubspot-api.ts`. La versión fijada es `2026-09`; no se debe cambiar automáticamente a una versión futura sin revisar sus notas de versión y ejecutar la suite de validación.

| Operación | Endpoint |
|---|---|
| Crear contacto | `POST /crm/objects/2026-09/contacts` |
| Buscar contacto por ID estable de solicitud | `POST /crm/objects/2026-09/contacts/search` |
| Leer grupo de propiedades | `GET /crm/properties/2026-09/contacts/groups/{groupName}` |
| Crear grupo de propiedades | `POST /crm/properties/2026-09/contacts/groups` |
| Leer propiedad | `GET /crm/properties/2026-09/contacts/{propertyName}` |
| Crear propiedad | `POST /crm/properties/2026-09/contacts` |
| Actualizar opciones de propiedad | `PATCH /crm/properties/2026-09/contacts/{propertyName}` |

Las APIs CRM v1–v3 pasan a estado no soportado en septiembre de 2027. La migración se hace directamente a versionado por fecha; no se debe migrar a otra versión numérica como paso intermedio. Los endpoints de CRM Objects y Properties utilizados por este proyecto tienen rutas equivalentes en `2026-09`.

### Validación obligatoria del portal antes de habilitar entregas

La versión `2026-09` aplica a las escrituras por API las reglas administrativas de validación del portal. Antes de habilitar la entrega de leads en cada entorno, revisar en HubSpot **Configuración → Objetos → Contactos → Crear registro** y las reglas condicionales de propiedades obligatorias. Confirmar que el payload de CotizaTuSeguro incluye todos los campos que el portal exige para crear un contacto.

Si HubSpot responde HTTP 400 por una regla de validación, el flujo clasifica la entrega como `needs_review` y no repite automáticamente el mismo payload. Corregir la configuración o el mapeo de campos con una prueba controlada antes de reactivar la entrega; no desactivar reglas del portal como solución automática.

## Persistencia, reintentos y rate limiting

Configurar `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` en Preview y Production para persistencia durable y rate limiting. Configurar `LEAD_RETRY_SECRET` como secreto privado independiente para autorizar el endpoint de reintentos; no incluir su valor en el repositorio ni en URLs. Las solicitudes se conservan hasta 30 días. Los errores transitorios (429/5xx, timeout o red) permanecen en la cola `pending`; los rechazos permanentes pasan a `failed` y requieren reconciliación manual. Programar `POST /api/leads/retry` con `Authorization: Bearer <LEAD_RETRY_SECRET>` y verificar el resultado antes de depender de la recuperación automática.

## Propiedades del contacto

El endpoint envía estas propiedades estándar de contacto:

- `email`: email ingresado; HubSpot lo usa como identificador habitual del contacto.
- `firstname` y `lastname`: nombre y apellido separados.
- `phone`: WhatsApp con espacios, paréntesis, puntos y guiones eliminados.
- `state`: provincia ingresada en el paso 2 del formulario.
- `city`: localidad o departamento ingresado en el paso 2 del formulario.
- `lifecyclestage`: `lead`.

El script `scripts/setup-hubspot-properties.ts` aprovisiona de forma idempotente el grupo `cotizatuseguro_leads` y las siguientes 11 propiedades. Solo crea elementos ausentes; nunca sobrescribe, archiva ni elimina propiedades existentes.

- `insurance_product`: lista desplegable. El portal HubSpot conectado actualmente conserva los valores internos históricos `auto`, `moto`, `hogar`, `consorcio`, `bicicletas` y `caucion_alquiler`, además de otras opciones antiguas. El backend envía los valores canónicos `bicicleta` y `caucion`. Las entradas históricas `caucion_alquiler` se normalizan a `caucion`.

La definición objetivo del aprovisionador utiliza los seis valores canónicos `auto`, `moto`, `hogar`, `consorcio`, `bicicleta` y `caucion`. La migración aprobada agrega únicamente `bicicleta` y `caucion` al enum existente mediante PATCH, conservando todas las opciones históricas y sus metadatos. No elimina, renombra, oculta ni reordena opciones existentes. El comando dedicado solo modifica `insurance_product`; no crea ni cambia otras propiedades.
- `insurance_request_id`: identificador único de la solicitud.
- `insurance_request_details`: texto de varias líneas legible en la ficha del contacto. Incluye producto, provincia, localidad y datos específicos del riesgo; límite de 900 caracteres.
- `lead_source`: origen del lead; usa `direct` cuando no hay UTM source.
- `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`, `gclid`, `fbclid`: atribución de campaña; los valores vacíos se omiten.

También se envían propiedades de consentimiento que deben existir en el portal si se conservan en el flujo: `privacy_consent`, `privacy_consent_at` y `privacy_policy_version`. El script de 11 propiedades no las crea ni las modifica.

## Ejecución del aprovisionamiento

Con la credencial configurada en un entorno seguro:

```bash
npm run hubspot:setup-properties
npm run hubspot:check-properties
```

El primer comando crea solo el grupo y las propiedades que falten. El segundo es de solo lectura y devuelve código distinto de cero si detecta propiedades faltantes o incompatibles. Para ejecutar la migración aditiva autorizada del enum en el portal seleccionado:

```bash
npm run hubspot:migrate-product-enum
npm run hubspot:check-properties
```

El comando de migración consulta `insurance_product`, conserva el arreglo completo de opciones existente, agrega solo los valores canónicos ausentes y vuelve a leer la propiedad para verificar el resultado. No toca otras propiedades, registros de contactos, workflows ni listas. Requiere `crm.schemas.contacts.read` y `crm.schemas.contacts.write`. Confirmar que la credencial corresponde al portal deseado antes de ejecutarlo; no ejecutar contra producción sin comprobar explícitamente el entorno.

## Verificación funcional

1. Usar un contacto ficticio claramente identificado como QA y un entorno de Preview autorizado.
2. Confirmar que una entrega efectivamente creada en HubSpot responde `201`, `status: "sent"` e incluye `requestId` y `contactId`. Las respuestas `202` con estado `pending` o `needs_review` significan que la solicitud quedó persistida, pero todavía no confirman la creación del contacto.
3. Buscar el contacto en HubSpot y verificar email, nombre, apellido, teléfono, provincia (`state`), localidad (`city`), producto, resumen legible del riesgo y atribución.
4. No usar datos de clientes reales para pruebas ni desactivar la protección del deployment para sortear restricciones de acceso.
5. Las pruebas automatizadas simulan `fetch`: no crean contactos en HubSpot y no validan que las propiedades existan en el portal. El evento de conversión `generate_lead` solo se dispara cuando la API confirma `status: "sent"`; las respuestas pendientes o para revisión no se cuentan como leads entregados.
