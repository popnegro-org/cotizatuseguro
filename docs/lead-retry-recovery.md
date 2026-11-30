# Recuperación segura de leads pendientes

## Estado y objetivo

El worker procesa hasta 3 solicitudes vencidas por ejecución, de forma secuencial. Cada solicitud usa un lease Redis por `requestId` y consulta HubSpot mediante `insurance_request_id` antes de crear un contacto.

**Importante sobre el flujo actual:** `deliverStoredLead()` incrementa y persiste `attempts` antes de llamar a `deliverLead()`. Por lo tanto, la condición `attempts > 0` se cumple también en la primera entrega procesada. La reconciliación requiere `crm.objects.contacts.read` desde el primer procesamiento, no solo en reintentos posteriores.

Al corte de auditoría del 2026-11-29, la cola productiva contiene seis registros `pending` con último error `hubspot_reconciliation_http_403`. Existe además un registro separado en estado `sent`, que no forma parte de la cola pendiente. Recontar la cola al iniciar cualquier recuperación; no asumir que el total seguirá siendo seis.

La cola productiva debe mantenerse sin reintentos hasta confirmar los scopes reales de la credencial de servidor (preferentemente Service Key) configurada como `HUBSPOT_ACCESS_TOKEN` en Vercel.

## Scopes mínimos

- `crm.objects.contacts.write`: creación de contactos.
- `crm.objects.contacts.read`: búsqueda/reconciliación previa a toda entrega procesada por el flujo actual.

La conexión OAuth del conector HubSpot no demuestra los scopes de la credencial configurada en Vercel. Verificar la Service Key o el token de aplicación usado por el runtime directamente en HubSpot. No copiar tokens a terminales compartidas, logs, issues o chat.

## Procedimiento para los registros existentes

1. Mantener desactivada la variable de repositorio `LEAD_RETRY_ENABLED`.
2. Confirmar en la credencial de servidor los dos scopes anteriores. Si falta `crm.objects.contacts.read`, corregir el alcance de la credencial y actualizarla directamente en Vercel Preview/Production si HubSpot emite una nueva.
3. Validar la credencial productiva con una operación autenticada de solo lectura sobre el endpoint `POST /crm/objects/2026-09/contacts/search`. No llamar a `POST /crm/objects/2026-09/contacts` ni al formulario público.
4. Obtener el conjunto actual de IDs desde el índice de pendientes de Redis y consultar individualmente cada `insurance_request_id` mediante `POST /crm/objects/2026-09/contacts/search` con la credencial productiva:
   - **HTTP 200 y exactamente un resultado:** clasificar como `matched`. El worker existente podrá reconciliarlo a `sent` después de una habilitación controlada; no modificar Redis manualmente.
   - **HTTP 200 y cero resultados:** conservarlo como `pending`. No crear durante esta fase de auditoría; el worker normal podrá procesarlo luego de una nueva búsqueda exitosa.
   - **Más de un resultado:** detener ese registro y derivarlo a revisión manual; no elegir un contacto automáticamente.
   - **HTTP 401/403, timeout, 429 o 5xx:** detener toda la recuperación. No interpretar un error de búsqueda como ausencia de contacto.
5. Comparar el total inicial con todos los resultados clasificados. No revelar propiedades personales en reportes; registrar únicamente conteos, códigos HTTP, estados y referencias internas protegidas.
6. Si aparece cualquier coincidencia múltiple o respuesta no concluyente, mantener el scheduler bloqueado y escalar ese registro. No modificar Redis manualmente.
7. Solo después de que todos los registros pendientes del corte tengan una búsqueda concluyente (uno o cero resultados por ID), evaluar la habilitación controlada. El worker repetirá la búsqueda antes de cada creación, aplicará el lease Redis y procesará el lote secuencial.

## Controles del scheduler

El workflow requiere simultáneamente:

- `LEAD_RETRY_ENABLED=true`
- `HUBSPOT_CONTACTS_READ_SCOPE_VERIFIED=verified-2026-11-18`
- Secreto `LEAD_RETRY_SECRET` configurado.

La segunda variable es un bloqueo de liberación explícito: no configurarla con el valor `verified-2026-11-18` hasta verificar los scopes reales y validar la búsqueda de solo lectura con la credencial productiva. La ejecución manual también respeta ambas condiciones.

El cron es cada cinco minutos; GitHub Actions serializa ejecuciones con `cancel-in-progress: false`. El endpoint procesa como máximo tres registros por llamada y tiene un límite HTTP de 60 segundos. Los errores de reconciliación mantienen el registro pendiente y no permiten crear un posible duplicado.

## Límites

- Este procedimiento no autoriza enviar leads reales, crear contactos de QA, alterar los registros pendientes ni reactivar producción.
- No ejecutar reconciliación masiva ni modificar Redis manualmente sin evidencia individual y respaldo del estado anterior.
- El merge del PR y cualquier habilitación de las variables de producción requieren autorización humana.
