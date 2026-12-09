<#-- APC giriş düzeni (U4, ADR 0031): taş zemin, solan çizim ızgarası, ortada beyaz kart. Her zaman
     açık tema (Ahen logosunun koyu sürümü yok). base şablonları bu makroyu kullanır. -->
<#macro registrationLayout bodyClass="" displayInfo=false displayMessage=true displayRequiredFields=false>
<!DOCTYPE html>
<html class="${properties.kcHtmlClass!}" lang="en" data-theme="light">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex, nofollow">
    <meta name="color-scheme" content="light">
    <title>${msg("loginTitle")}</title>
    <link rel="icon" type="image/svg+xml" href="${url.resourcesPath}/img/apc-mark.svg">
    <link rel="icon" type="image/png" sizes="32x32" href="${url.resourcesPath}/img/apc-icon-32.png">
    <#if properties.styles?has_content>
        <#list properties.styles?split(' ') as style>
            <link href="${url.resourcesPath}/${style}" rel="stylesheet">
        </#list>
    </#if>
    <script type="module">
        <#outputformat "JavaScript">
        import { startSessionPolling } from ${(url.resourcesPath + "/js/authChecker.js")?c};
        startSessionPolling(${url.ssoLoginInOtherTabsUrl?c});
        </#outputformat>
    </script>
    <#if authenticationSession??>
        <script type="module">
            <#outputformat "JavaScript">
            import { checkAuthSession } from ${(url.resourcesPath + "/js/authChecker.js")?c};
            checkAuthSession(${authenticationSession.authSessionIdHash?c});
            </#outputformat>
        </script>
    </#if>
</head>
<body class="${properties.kcBodyClass!} ${bodyClass}" data-page-id="login-${pageId}">
<div class="apc-signin">
    <div class="apc-signin-grid" aria-hidden="true"></div>
    <main class="apc-signin-card">
        <img class="apc-signin-logo" src="${url.resourcesPath}/img/ahen-maden-logo.png" alt="Ahen Maden">
        <#if auth?has_content && auth.showUsername() && !auth.showResetCredentials()>
            <#nested "show-username">
            <div class="apc-attempted">
                <span id="kc-attempted-username">${auth.attemptedUsername}</span>
                <a id="reset-login" href="${url.loginRestartFlowUrl}">${msg("restartLoginTooltip")}</a>
            </div>
        <#else>
            <h1 id="kc-page-title"><#nested "header"></h1>
            <#nested "subtitle">
        </#if>

        <#if displayMessage && message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
            <div class="apc-notice apc-notice-${message.type}" role="<#if message.type = 'error'>alert<#else>status</#if>">
                ${kcSanitize(message.summary)?no_esc}
            </div>
        </#if>

        <#nested "form">

        <#if auth?has_content && auth.showTryAnotherWayLink()>
            <form id="kc-select-try-another-way-form" action="${url.loginAction}" method="post">
                <input type="hidden" name="tryAnotherWay" value="on">
                <button type="submit" class="apc-link-button">${msg("doTryAnotherWay")}</button>
            </form>
        </#if>

        <#nested "socialProviders">

        <#if displayInfo>
            <div class="apc-signin-info">
                <#nested "info">
            </div>
        </#if>
    </main>
    <footer class="apc-signin-foot">
        <img src="${url.resourcesPath}/img/apc-mark.svg" alt="" width="20" height="20">
        <span>${msg("apcFooter")}</span>
    </footer>
</div>
</body>
</html>
</#macro>
