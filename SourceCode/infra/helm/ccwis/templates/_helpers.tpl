{{/* Common labels (docs/plans/aws-deployment-plan.md phase 1). */}}
{{- define "ccwis.labels" -}}
app.kubernetes.io/part-of: ccwis
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/version: {{ .Values.image.tag | default .Chart.AppVersion | quote }}
{{- end }}

{{/* An application image from the environment's registry at the release tag. */}}
{{- define "ccwis.image" -}}
{{- $root := index . 0 -}}{{- $name := index . 1 -}}
{{- if $root.Values.image.registry -}}
{{ $root.Values.image.registry }}/{{ $name }}:{{ required "image.tag is required" $root.Values.image.tag }}
{{- else -}}
ccwis/{{ $name }}:{{ $root.Values.image.tag | default "dev" }}
{{- end -}}
{{- end }}

{{/* The identity provider issuer the API trusts and the web app signs in with. */}}
{{- define "ccwis.issuer" -}}
https://{{ required "hosts.sso is required" .Values.hosts.sso }}/realms/ccwis
{{- end }}

{{/* Locked-down container defaults: non-root, read-only root filesystem, no privilege escalation. */}}
{{- define "ccwis.containerSecurity" -}}
securityContext:
  runAsNonRoot: true
  allowPrivilegeEscalation: false
  readOnlyRootFilesystem: true
  capabilities: { drop: ["ALL"] }
  seccompProfile: { type: RuntimeDefault }
{{- end }}
