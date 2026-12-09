<#-- APC giriş formu (U4): tek hata iletisi (hangisinin yanlış olduğu söylenmez), kendi kendine kayıt yok -->
<#import "template.ftl" as layout>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('username','password') displayInfo=true; section>
    <#if section = "header">
        ${msg("loginAccountTitle")}
    <#elseif section = "subtitle">
        <p class="apc-signin-sub">${msg("apcTagline")}</p>
    <#elseif section = "form">
        <#if realm.password>
            <#assign hasError = messagesPerField.existsError('username','password')>
            <form id="kc-form-login" class="apc-form" onsubmit="login.disabled = true; return true;" action="${url.loginAction}" method="post" novalidate>
                <#if hasError>
                    <div class="apc-notice apc-notice-error" role="alert" id="input-error">
                        ${kcSanitize(messagesPerField.getFirstError('username','password'))?no_esc}
                    </div>
                </#if>
                <#if !usernameHidden??>
                    <div class="apc-field">
                        <label for="username" class="apc-label"><#if !realm.loginWithEmailAllowed>${msg("username")}<#elseif !realm.registrationEmailAsUsername>${msg("usernameOrEmail")}<#else>${msg("email")}</#if></label>
                        <input id="username" class="apc-input" name="username" value="${(login.username!'')}" type="text"
                               autofocus autocomplete="username" dir="ltr"
                               <#if hasError>aria-invalid="true" aria-describedby="input-error"</#if>>
                    </div>
                </#if>
                <div class="apc-field">
                    <label for="password" class="apc-label">${msg("password")}</label>
                    <input id="password" class="apc-input" name="password" type="password" autocomplete="current-password" dir="ltr"
                           <#if hasError>aria-invalid="true" aria-describedby="input-error"</#if>>
                </div>
                <#if (realm.rememberMe && !usernameHidden??) || realm.resetPasswordAllowed>
                    <div class="apc-form-row">
                        <#if realm.rememberMe && !usernameHidden??>
                            <label class="apc-check">
                                <input id="rememberMe" name="rememberMe" type="checkbox"<#if login.rememberMe??> checked</#if>>
                                ${msg("rememberMe")}
                            </label>
                        <#else>
                            <span></span>
                        </#if>
                        <#if realm.resetPasswordAllowed>
                            <a href="${url.loginResetCredentialsUrl}">${msg("doForgotPassword")}</a>
                        </#if>
                    </div>
                </#if>
                <input type="hidden" id="id-hidden-input" name="credentialId" <#if auth.selectedCredential?has_content>value="${auth.selectedCredential}"</#if>>
                <button class="apc-btn apc-btn-primary apc-btn-block" name="login" id="kc-login" type="submit">${msg("doLogIn")}</button>
            </form>
        </#if>
    <#elseif section = "info">
        ${msg("apcNoAccount")}
    </#if>
</@layout.registrationLayout>
