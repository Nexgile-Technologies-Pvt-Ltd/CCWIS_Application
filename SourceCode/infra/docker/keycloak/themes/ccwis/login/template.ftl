<#-- CCWIS (increment 81): the Keycloak v2 login template with the CCWIS logo and footer. -->
<#import "field.ftl" as field>
<#import "footer.ftl" as loginFooter>
<#macro username>
  <#assign label>
    <#if !realm.loginWithEmailAllowed>${msg("username")}<#elseif !realm.registrationEmailAsUsername>${msg("usernameOrEmail")}<#else>${msg("email")}</#if>
  </#assign>
  <@field.group name="username" label=label>
    <div class="${properties.kcInputGroup}">
      <div class="${properties.kcInputGroupItemClass} ${properties.kcFill}">
        <span class="${properties.kcInputClass} ${properties.kcFormReadOnlyClass}">
          <input id="kc-attempted-username" value="${auth.attemptedUsername}" readonly>
        </span>
      </div>
      <div class="${properties.kcInputGroupItemClass}">
        <button id="reset-login" class="${properties.kcFormPasswordVisibilityButtonClass} kc-login-tooltip" type="button" 
              aria-label="${msg('restartLoginTooltip')}" onclick="location.href='${url.loginRestartFlowUrl}'">
            <i class="fa-sync-alt fas" aria-hidden="true"></i>
            <span class="kc-tooltip-text">${msg("restartLoginTooltip")}</span>
        </button>
      </div>
    </div>
  </@field.group>
</#macro>

<#macro registrationLayout bodyClass="" displayInfo=false displayMessage=true displayRequiredFields=false>
<!DOCTYPE html>
<html class="${properties.kcHtmlClass!}" lang="${lang}"<#if realm.internationalizationEnabled> dir="${(locale.rtl)?then('rtl','ltr')}"</#if>>

<head>
    <meta charset="utf-8">
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <meta name="robots" content="noindex, nofollow">
    <meta name="color-scheme" content="light${darkMode?then(' dark', '')}">
    <meta name="viewport" content="width=device-width, initial-scale=1">

    <#if properties.meta?has_content>
        <#list properties.meta?split(' ') as meta>
            <meta name="${meta?split('==')[0]}" content="${meta?split('==')[1]}"/>
        </#list>
    </#if>
    <title>${msg("loginTitle",(realm.displayName!''))}</title>
    <link rel="icon" href="${url.resourcesPath}/img/favicon.ico" />
    <#if properties.stylesCommon?has_content>
        <#list properties.stylesCommon?split(' ') as style>
            <link href="${url.resourcesCommonPath}/${style}" rel="stylesheet" />
        </#list>
    </#if>
    <#if properties.styles?has_content>
        <#list properties.styles?split(' ') as style>
            <link href="${url.resourcesPath}/${style}" rel="stylesheet" />
        </#list>
    </#if>
    <script type="importmap">
        {
            "imports": {
                "rfc4648": "${url.resourcesCommonPath}/vendor/rfc4648/rfc4648.js"
            }
        }
    </script>
    <#if darkMode>
      <script type="module" async blocking="render">
          const DARK_MODE_CLASS = "${properties.kcDarkModeClass}";
          const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

          updateDarkMode(mediaQuery.matches);
          mediaQuery.addEventListener("change", (event) => updateDarkMode(event.matches));

          function updateDarkMode(isEnabled) {
            const { classList } = document.documentElement;

            if (isEnabled) {
              classList.add(DARK_MODE_CLASS);
            } else {
              classList.remove(DARK_MODE_CLASS);
            }
          }
      </script>
    </#if>
    <#if properties.scripts?has_content>
        <#list properties.scripts?split(' ') as script>
            <script src="${url.resourcesPath}/${script}" type="text/javascript"></script>
        </#list>
    </#if>
    <#if scripts??>
        <#list scripts as script>
            <script src="${script}" type="text/javascript"></script>
        </#list>
    </#if>
    <script type="module" src="${url.resourcesPath}/js/passwordVisibility.js"></script>
    <script type="module">
        import { startSessionPolling } from "${url.resourcesPath}/js/authChecker.js";

        startSessionPolling(
            "${url.ssoLoginInOtherTabsUrl?no_esc}"
        );
    </script>
    <script type="module">
        document.addEventListener("click", (event) => {
            const link = event.target.closest("a[data-once-link]");

            if (!link) {
                return;
            }

            if (link.getAttribute("aria-disabled") === "true") {
                event.preventDefault();
                return;
            }

            const { disabledClass } = link.dataset;

            if (disabledClass) {
                link.classList.add(...disabledClass.trim().split(/\s+/));
            }

            link.setAttribute("role", "link");
            link.setAttribute("aria-disabled", "true");
        });
    </script>
    <#if authenticationSession??>
        <script type="module">
            import { checkAuthSession } from "${url.resourcesPath}/js/authChecker.js";

            checkAuthSession(
                "${authenticationSession.authSessionIdHash}"
            );
        </script>
    </#if>
    <script>
      // Workaround for https://bugzilla.mozilla.org/show_bug.cgi?id=1404468
      const isFirefox = true;
    </script>
</head>

<body id="keycloak-bg" class="${properties.kcBodyClass!} ccwis-split-page" data-page-id="login-${pageId}">
<div class="ccwis-split">
<#-- PO 2026-11-11 (login mockup): the product panel; decorative pictures, the words carry the meaning. -->
<aside class="ccwis-hero" aria-label="${msg("ccwisAbout")}">
  <img class="ccwis-hero-img" src="${url.resourcesPath}/img/ccwis-hero.jpg" alt="${msg("ccwisHeroAlt")}" width="1108" height="860" />
</aside>
<div class="ccwis-panel">
<div class="${properties.kcLogin!}">
  <div class="${properties.kcLoginContainer!}">
    <header id="kc-header" class="pf-v5-c-login__header">
      <div id="kc-header-wrapper" class="pf-v5-c-brand ccwis-env">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M19.8 18.4 14 10.67V6.5l1.35-1.69A.5.5 0 0 0 14.96 4H9.04a.5.5 0 0 0-.39.81L10 6.5v4.17L4.2 18.4A1 1 0 0 0 5 20h14a1 1 0 0 0 .8-1.6z"/></svg>
        <span class="ccwis-env-text"><span>${msg("ccwisEnvBadge1")}</span><span class="ccwis-env-sep" aria-hidden="true">|</span><span>${msg("ccwisEnvBadge2")}</span></span>
      </div>
    </header>
    <main class="${properties.kcLoginMain!}">
      <div class="${properties.kcLoginMainHeader!}">
        <h1 class="${properties.kcLoginMainTitle!}" id="kc-page-title"><#nested "header"></h1>
        <#if pageId == "login"><p class="ccwis-subtitle">${msg("ccwisSignInSubtitle")}</p></#if>
        <#if realm.internationalizationEnabled  && locale.supported?size gt 1>
        <div class="${properties.kcLoginMainHeaderUtilities!}">
          <div class="${properties.kcInputClass!}">
            <select
              aria-label="${msg("languages")}"
              id="login-select-toggle"
              onchange="if (this.value) window.location.href=this.value"
            >
              <#list locale.supported?sort_by("label") as l>
                <option
                  value="${l.url}"
                  ${(l.languageTag == locale.currentLanguageTag)?then('selected','')}
                >
                  ${l.label}
                </option>
              </#list>
            </select>
            <span class="${properties.kcFormControlUtilClass}">
              <span class="${properties.kcFormControlToggleIcon!}">
                <svg
                  class="pf-v5-svg"
                  viewBox="0 0 320 512"
                  fill="currentColor"
                  aria-hidden="true"
                  role="img"
                  width="1em"
                  height="1em"
                >
                  <path
                    d="M31.3 192h257.3c17.8 0 26.7 21.5 14.1 34.1L174.1 354.8c-7.8 7.8-20.5 7.8-28.3 0L17.2 226.1C4.6 213.5 13.5 192 31.3 192z"
                  >
                  </path>
                </svg>
              </span>
            </span>
          </div>
        </div>
        </#if>
      </div>
      <div class="${properties.kcLoginMainBody!}">
        <#if !(auth?has_content && auth.showUsername() && !auth.showResetCredentials())>
            <#if displayRequiredFields>
                <div class="${properties.kcContentWrapperClass!}">
                    <div class="${properties.kcLabelWrapperClass!} subtitle">
                        <span class="${properties.kcInputHelperTextItemTextClass!}">
                          <span class="${properties.kcInputRequiredClass!}">*</span> ${msg("requiredFields")}
                        </span>
                    </div>
                </div>
            </#if>
        <#else>
            <#if displayRequiredFields>
                <div class="${properties.kcContentWrapperClass!}">
                    <div class="${properties.kcLabelWrapperClass!} subtitle">
                        <span class="${properties.kcInputHelperTextItemTextClass!}">
                          <span class="${properties.kcInputRequiredClass!}">*</span> ${msg("requiredFields")}
                        </span>
                    </div>
                    <div class="${properties.kcFormClass} ${properties.kcContentWrapperClass}">
                        <#nested "show-username">
                        <@username />
                    </div>
                </div>
            <#else>
                <div class="${properties.kcFormClass} ${properties.kcContentWrapperClass}">
                  <#nested "show-username">
                  <@username />
                </div>
            </#if>
        </#if>

        <#-- App-initiated actions should not see warning messages about the need to complete the action -->
        <#-- during login.                                                                               -->
        <#if displayMessage && message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
            <div class="${properties.kcAlertClass!} pf-m-${(message.type = 'error')?then('danger', message.type)}">
                <div class="${properties.kcAlertIconClass!}">
                    <#if message.type = 'success'><span class="${properties.kcFeedbackSuccessIcon!}"></span></#if>
                    <#if message.type = 'warning'><span class="${properties.kcFeedbackWarningIcon!}"></span></#if>
                    <#if message.type = 'error'><span class="${properties.kcFeedbackErrorIcon!}"></span></#if>
                    <#if message.type = 'info'><span class="${properties.kcFeedbackInfoIcon!}"></span></#if>
                </div>
                <span class="${properties.kcAlertTitleClass!} kc-feedback-text">${kcSanitize(message.summary)?no_esc}</span>
            </div>
        </#if>

        <#nested "form">

        <#-- PO 2026-11-11: help links under the sign-in form; CCWIS's public pages (no sign-in), in a new tab. -->
        <#if pageId == "login">
          <p class="ccwis-links">
            <#if !realm.resetPasswordAllowed>
              <a href="/legal/help.html#password" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12.65 10A5.99 5.99 0 0 0 7 6c-3.31 0-6 2.69-6 6s2.69 6 6 6a5.99 5.99 0 0 0 5.65-4H17v4h4v-4h2v-4H12.65zM7 14c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z"/></svg>${msg("ccwisForgotPassword")}<span class="ccwis-sr-only"> (opens in a new tab)</span></a>
              <span class="ccwis-links-sep" aria-hidden="true"></span>
            </#if>
            <a href="/legal/help.html" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M11 18h2v-2h-2v2zm1-16C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm0-14c-2.21 0-4 1.79-4 4h2c0-1.1.9-2 2-2s2 .9 2 2c0 2-3 1.75-3 5h2c0-2.25 3-2.5 3-5 0-2.21-1.79-4-4-4z"/></svg>${msg("ccwisHelpSupport")}<span class="ccwis-sr-only"> (opens in a new tab)</span></a>
          </p>
        </#if>

        <#-- Increment 157 (CJAMS sign-in WARNING, video 1 f0001): authorised use and consent to monitoring. -->
        <section id="ccwis-monitoring" class="ccwis-monitoring" aria-labelledby="ccwis-monitoring-title">
          <svg class="ccwis-notice-icon" viewBox="0 0 24 24" width="36" height="36" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm-2 16-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z"/></svg>
          <p><strong id="ccwis-monitoring-title">${msg("ccwisSecurityTitle")}</strong><br />${msg("ccwisSecurityText")}</p>
        </section>

        <#if auth?has_content && auth.showTryAnotherWayLink()>
          <form id="kc-select-try-another-way-form" action="${url.loginAction}" method="post" novalidate="novalidate">
              <input type="hidden" name="tryAnotherWay" value="on"/>
              <a id="try-another-way" href="javascript:document.forms['kc-select-try-another-way-form'].requestSubmit()"
                  class="${properties.kcButtonSecondaryClass} ${properties.kcButtonBlockClass} ${properties.kcMarginTopClass}">
                    ${kcSanitize(msg("doTryAnotherWay"))?no_esc}
              </a>
          </form>
        </#if>

          <div class="${properties.kcLoginMainFooter!}">
              <#nested "socialProviders">

              <#if displayInfo>
                  <div id="kc-info" class="${properties.kcLoginMainFooterBand!} ${properties.kcFormClass}">
                      <div id="kc-info-wrapper" class="${properties.kcLoginMainFooterBandItem!}">
                          <#nested "info">
                      </div>
                  </div>
              </#if>
          </div>
      </div>

        <div class="${properties.kcLoginMainFooter!}">
            <@loginFooter.content/>
        </div>
    </main>
  </div>
</div>
</div>
</div>
<style>
/* In the page, not ccwis.css: Keycloak keeps one resource URL per server version, so browsers
   would keep a cached stylesheet after a theme change. */
/* The Strategic MindZ logo on a white chip (as in the application footer). */
.ccwis-powered {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
}
.ccwis-footer a.ccwis-vendor {
  display: inline-flex;
  padding: 0.2rem 0.45rem;
  border-radius: 6px;
  background: #ffffff;
  line-height: 0;
  text-decoration: none;
}
.ccwis-vendor img {
  display: block;
  height: 2.25rem;
  width: auto;
}
/* Increment 157: the monitoring notice under the sign-in form (dark red on white: 7:1 contrast). */
.ccwis-monitoring {
  margin-top: 1.25rem;
  font-size: 0.8rem;
  line-height: 1.45;
  text-align: justify;
}
.ccwis-monitoring p {
  margin: 0;
}
.ccwis-warning {
  color: #a4161a;
}
/* ---------- PO 2026-11-11 (login mockup, exact): one screen, the picture at the left, the card at
   the right. Colours sampled from the mockup. ---------- */
html, body#keycloak-bg.ccwis-split-page {
  height: auto;
  min-height: 100%;
}
body#keycloak-bg.ccwis-split-page {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  min-height: 100vh;
  min-height: 100dvh;
  margin: 0;
  padding: 0;
  background: #eef4fb;
  background-image: none;
  overflow-x: hidden;
}
.ccwis-split {
  display: grid;
  /* The picture is 1108 x 860: its column is its height (the window minus the 3.5rem footer)
     times that ratio, at most 66% of the page, so the whole picture shows with nothing cropped. */
  /* Plus the 2.75rem the card's rounded corner overlaps, so the picture is never under it. */
  /* The picture column is 66% as in the mockup (its right 2.75rem lie under the card's corner),
     never wider than the picture's ratio allows, and the card always keeps at least 30rem. */
  grid-template-columns: minmax(0, min(66%, (100vh - 3.5rem) * 1.288 + 2.75rem, 100% - 30rem)) minmax(0, 1fr);
  grid-template-columns: minmax(0, min(66%, (100dvh - 3.5rem) * 1.288 + 2.75rem, 100% - 30rem)) minmax(0, 1fr);
  min-height: 0;
}
.ccwis-hero {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  /* Behind the picture: sky to ground, seen in the corner notch and under a short picture. */
  background: linear-gradient(180deg, #2a6bb5 0%, #0b4f9c 55%, #051d39 100%);
}
.ccwis-hero-img {
  /* As wide as the panel; on a taller panel (16:10 screens) the dark band shows under it, on a
     wider one it is cropped a little top and bottom. It never sets the panel's height. */
  position: absolute;
  /* The right 2.75rem is under the card's corner: the picture stops before it. */
  inset: 0 2.75rem 0 0;
  display: block;
  width: calc(100% - 2.75rem);
  height: 100%;
  object-fit: contain;
  object-position: left top;
}
.ccwis-panel {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  margin-left: -2.75rem;
  /* The mockup's gaps: 42px picture-edge to card, 47px card to page edge (at 1672 wide). */
  padding: clamp(0.5rem, 2vh, 2.5rem) clamp(1.5rem, 2.8vw, 3rem) clamp(0.5rem, 2vh, 2.5rem) calc(2.75rem + clamp(1.5rem, 2.5vw, 2.75rem));
  border-radius: 2.75rem 0 0 0;
  background: #e7f3fe;
}
body#keycloak-bg.ccwis-split-page > .ccwis-split .pf-v5-c-login,
body#keycloak-bg.ccwis-split-page .pf-v5-c-login__container {
  width: 100%;
  /* The mockup's card is 28.4% of the page wide (475px of 1672). */
  max-width: clamp(28rem, 28.4vw, 36rem);
  min-height: 0;
  margin: 0;
  padding: 0;
  background: none;
  grid-template-columns: minmax(0, 1fr);
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-login__container {
  display: flex;
  flex-direction: column;
  padding: clamp(1rem, 2.5vh, 1.75rem) clamp(1.25rem, 2vw, 2rem);
  border-radius: 1.25rem;
  background: #fefefe;
  box-shadow: 0 16px 48px rgba(11, 63, 143, 0.14);
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-login__main,
body#keycloak-bg.ccwis-split-page .pf-v5-c-login__header,
body#keycloak-bg.ccwis-split-page .pf-v5-c-login__main-header {
  border: 0;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-login__header {
  margin: 0 0 clamp(1rem, 3vh, 2rem);
  padding: 0;
}
body#keycloak-bg.ccwis-split-page #kc-header-wrapper.ccwis-env {
  display: flex;
  flex-direction: row;
  box-sizing: border-box;
  width: 100%;
  max-width: none;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  margin: 0;
  padding: 0.5rem 0.6rem;
  border-radius: 0.5rem;
  background: #d5ebfe;
  color: #0b5cad;
  font-size: clamp(0.56rem, 0.56vw, 0.66rem);
  font-weight: 800;
  letter-spacing: -0.02em;
  text-transform: uppercase;
}
.ccwis-env-text {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0 0.5rem;
}
.ccwis-env-text > span {
  white-space: nowrap;
}
body#keycloak-bg.ccwis-split-page #kc-header-wrapper.ccwis-env > svg {
  flex: none;
  color: #0b5cad;
  opacity: 1;
}
body#keycloak-bg.ccwis-split-page #kc-header-wrapper.ccwis-env > span {
  margin: 0;
  font-size: inherit;
  color: inherit;
}
.ccwis-env-sep {
  font-weight: 400;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-login__main {
  margin: 0;
  padding: 0;
  border: 0;
  box-shadow: none;
  background: none;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-login__main-header {
  display: block;
  padding: 0;
  margin-bottom: clamp(1rem, 2.5vh, 1.75rem);
}
body#keycloak-bg.ccwis-split-page #kc-page-title {
  margin: 0;
  font-size: clamp(1.75rem, 3.6vh, 2.25rem);
  font-weight: 800;
  line-height: 1.1;
  color: #0f2342;
}
.ccwis-subtitle {
  margin: 0.25rem 0 0;
  font-size: 1.05rem;
  color: #4a5563;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-login__main-body {
  padding: 0;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-form__label,
body#keycloak-bg.ccwis-split-page .pf-v5-c-form__label-text {
  font-size: 0.95rem;
  font-weight: 700;
  color: #0f2342;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-form__group + .pf-v5-c-form__group {
  margin-top: clamp(0.5rem, 1.5vh, 1rem);
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control {
  border: 1px solid #c6ceda;
  border-radius: 0.6rem;
  background: #f9fbfe;
  box-shadow: none;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control::after {
  display: none;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control:focus-within {
  border-color: #0b5cad;
  box-shadow: 0 0 0 3px rgba(11, 92, 173, 0.2);
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control > input {
  min-height: 2.5rem;
  padding-top: 0.3rem;
  padding-bottom: 0.3rem;
  font-size: 0.95rem;
  background: transparent;
}
/* A remembered sign-in: the browser's autofill colour is kept off the field. */
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control > input:-webkit-autofill,
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control > input:-webkit-autofill:focus {
  -webkit-box-shadow: 0 0 0 1000px #f9fbfe inset;
  -webkit-text-fill-color: #1a2330;
}
/* One eye only: the page's own show-password button, not the browser's. */
body#keycloak-bg.ccwis-split-page input::-ms-reveal,
body#keycloak-bg.ccwis-split-page input::-webkit-credentials-auto-fill-button {
  display: none;
}
body#keycloak-bg.ccwis-split-page #username,
body#keycloak-bg.ccwis-split-page #password {
  padding-left: 2.8rem;
}
/* The field icons sit on the field's frame, not in the input, so autofill cannot hide them. */
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control:has(> #username),
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control:has(> #password) {
  position: relative;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control:has(> #username)::before,
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control:has(> #password)::before {
  content: '';
  position: absolute;
  left: 0.9rem;
  top: 50%;
  width: 1.25rem;
  height: 1.25rem;
  margin-top: -0.625rem;
  pointer-events: none;
  background-repeat: no-repeat;
  background-size: contain;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control:has(> #username)::before {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236b7686' stroke-width='1.8' stroke-linecap='round'%3E%3Ccircle cx='12' cy='8' r='4'/%3E%3Cpath d='M4 21c0-4 3.6-7 8-7s8 3 8 7'/%3E%3C/svg%3E");
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control:has(> #password)::before {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%236b7686' stroke-width='1.8' stroke-linecap='round'%3E%3Crect x='5' y='10' width='14' height='11' rx='2'/%3E%3Cpath d='M8 10V7a4 4 0 0 1 8 0v3'/%3E%3C/svg%3E");
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-input-group .pf-v5-c-form-control {
  border-right: 0;
  border-radius: 0.6rem 0 0 0.6rem;
}
body#keycloak-bg.ccwis-split-page .pf-v5-c-input-group .pf-v5-c-button.pf-m-control {
  border: 1px solid #c6ceda;
  border-left: 0;
  border-radius: 0 0.6rem 0.6rem 0;
  background: #f9fbfe;
  color: #4a5563;
}
body#keycloak-bg.ccwis-split-page #kc-login {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  min-height: 2.75rem;
  margin-top: clamp(0.6rem, 1.5vh, 1rem);
  border: 0;
  border-radius: 0.5rem;
  background: #0154a6;
  font-size: 1.05rem;
  font-weight: 700;
  color: #ffffff;
}
body#keycloak-bg.ccwis-split-page #kc-login:hover {
  background: #004283;
}
body#keycloak-bg.ccwis-split-page #kc-login::before {
  content: '';
  width: 1.5rem;
  height: 1.5rem;
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M10 17l5-5-5-5M15 12H3M13 3h5a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-5'/%3E%3C/svg%3E") center / contain no-repeat;
}
.ccwis-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 0.25rem 1rem;
  white-space: nowrap;
  margin: clamp(0.75rem, 2vh, 1.25rem) 0 0;
}
body#keycloak-bg .ccwis-links a {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 1.5rem;
  font-size: 0.9rem;
  font-weight: 700;
  color: #1a62c2;
  text-decoration: none;
}
body#keycloak-bg .ccwis-links a:hover {
  text-decoration: underline;
}
.ccwis-links-sep {
  width: 1px;
  height: 1.6rem;
  background: #1a62c2;
}
body#keycloak-bg.ccwis-split-page .ccwis-monitoring {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  margin-top: clamp(0.75rem, 2vh, 1.25rem);
  padding: 0.9rem 1rem;
  border: 0;
  border-radius: 0.85rem;
  background: #e2effd;
  color: #1a2330;
  font-size: 0.82rem;
  line-height: 1.5;
  text-align: left;
}
body#keycloak-bg.ccwis-split-page .ccwis-monitoring strong {
  display: inline-block;
  margin-bottom: 0.15rem;
  font-size: 1rem;
  color: #0f2342;
}
.ccwis-notice-icon {
  flex: none;
  color: #0b5cad;
}
/* The footer: the product line, the link group with the accessibility mark, Powered by. */
body#keycloak-bg.ccwis-split-page .ccwis-footer {
  position: static;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 1.5rem;
  padding: 0.8rem 2rem;
  background: #052141;
  color: #ffffff;
  font-size: clamp(0.85rem, 0.82vw, 1.05rem);
}
.ccwis-footer-product {
  white-space: nowrap;
  flex: 1 1 auto;
  min-width: 0;
}
body#keycloak-bg.ccwis-split-page .ccwis-footer > .ccwis-legal,
body#keycloak-bg.ccwis-split-page .ccwis-footer > .ccwis-powered {
  flex: none;
  white-space: nowrap;
}
.ccwis-legal {
  display: flex;
  align-items: center;
  margin-right: clamp(1rem, 4vw, 5rem);
}
body#keycloak-bg .ccwis-footer .ccwis-legal a {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 1.5rem;
  padding: 0 clamp(0.6rem, 1vw, 1.25rem);
  border-right: 1px solid rgba(255, 255, 255, 0.55);
  color: #ffffff;
  text-decoration: none;
}
body#keycloak-bg .ccwis-footer .ccwis-legal a:hover {
  text-decoration: underline;
}
body#keycloak-bg .ccwis-footer .ccwis-legal a:last-child {
  border-right: 0;
}
/* Short windows (laptops at 768 tall): the card keeps the same parts, a little smaller. */
@media (max-height: 52rem) {
  .ccwis-panel {
    padding-top: 0.5rem;
    padding-bottom: 0.5rem;
  }
  body#keycloak-bg.ccwis-split-page .pf-v5-c-login__container {
    padding: 0.9rem clamp(1.25rem, 3vw, 2.5rem);
    border-radius: 1.25rem;
  }
  body#keycloak-bg.ccwis-split-page .pf-v5-c-login__header {
    margin-bottom: 0.6rem;
  }
  body#keycloak-bg.ccwis-split-page #kc-header-wrapper.ccwis-env {
    padding: 0.45rem 0.9rem;
  }
  body#keycloak-bg.ccwis-split-page .pf-v5-c-login__main-header {
    margin-bottom: 0.6rem;
  }
  body#keycloak-bg.ccwis-split-page #kc-page-title {
    font-size: 2rem;
  }
  .ccwis-subtitle {
    font-size: 1rem;
    margin-top: 0.1rem;
  }
  body#keycloak-bg.ccwis-split-page .pf-v5-c-form__label,
  body#keycloak-bg.ccwis-split-page .pf-v5-c-form__label-text {
    font-size: 0.95rem;
  }
  body#keycloak-bg.ccwis-split-page .pf-v5-c-form__group + .pf-v5-c-form__group {
    margin-top: 0.5rem;
  }
  body#keycloak-bg.ccwis-split-page .pf-v5-c-form-control > input {
    min-height: 2.4rem;
    font-size: 0.95rem;
  }
  body#keycloak-bg.ccwis-split-page #kc-login {
    min-height: 2.7rem;
    margin-top: 0.6rem;
    font-size: 1.1rem;
  }
  .ccwis-links {
    margin-top: 0.5rem;
  }
  body#keycloak-bg .ccwis-links a {
    font-size: 0.95rem;
  }
  body#keycloak-bg.ccwis-split-page .ccwis-monitoring {
    margin-top: 0.7rem;
    padding: 0.75rem 1rem;
    font-size: 0.85rem;
  }
  body#keycloak-bg.ccwis-split-page .ccwis-monitoring strong {
    font-size: 1rem;
  }
  .ccwis-notice-icon {
    width: 34px;
    height: 34px;
  }
}
/* Narrow desktops (to 1344px): a more compact footer so it stays on one row. */
@media (max-width: 84rem) {
  body#keycloak-bg.ccwis-split-page .ccwis-footer {
    gap: 0.75rem;
    padding: 0.6rem 1.25rem;
    font-size: 0.8rem;
  }
  .ccwis-legal {
    margin-right: 0.5rem;
  }
  body#keycloak-bg .ccwis-footer .ccwis-legal a {
    padding: 0 0.5rem;
  }
  body#keycloak-bg.ccwis-split-page .ccwis-vendor img {
    height: 1.75rem;
  }
}
@media (max-width: 62rem) {
  .ccwis-split {
    grid-template-columns: minmax(0, 1fr);
  }
  .ccwis-hero {
    display: none;
  }
  .ccwis-panel {
    margin-left: 0;
    border-radius: 0;
  }
  body#keycloak-bg.ccwis-split-page .ccwis-footer {
    flex-wrap: wrap;
  }
}
.ccwis-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
</style>
<footer class="ccwis-footer">
  <span class="ccwis-footer-product">${msg("ccwisFooterProduct")}</span>
  <nav class="ccwis-legal" aria-label="${msg("ccwisLegalNav")}">
    <a href="/legal/accessibility.html" target="_blank" rel="noopener"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm9 7h-6v13h-2v-6h-2v6H9V9H3V7h18v2z"/></svg>${msg("ccwisAccessibility")}<span class="ccwis-sr-only"> (opens in a new tab)</span></a>
    <a href="/legal/privacy.html" target="_blank" rel="noopener">${msg("ccwisPrivacy")}<span class="ccwis-sr-only"> (opens in a new tab)</span></a>
    <a href="/legal/terms.html" target="_blank" rel="noopener">${msg("ccwisTerms")}<span class="ccwis-sr-only"> (opens in a new tab)</span></a>
  </nav>
  <span class="ccwis-powered">Powered by <a class="ccwis-vendor" href="https://strategicmindz.com/" target="_blank" rel="noopener noreferrer"><img src="${url.resourcesPath}/img/smz-logo.webp" alt="Strategic MindZ" width="104" height="36" /><span class="ccwis-sr-only"> (opens in a new tab)</span></a></span>
</footer>
</body>
</html>
</#macro>
