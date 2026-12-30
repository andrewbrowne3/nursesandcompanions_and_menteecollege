// Request Information page: two forms ("Email Me Program Information" and
// "Request a Callback"). The site has no backend endpoint for them, so
// submitting opens the visitor's own email app with the request filled in.
(function () {
    var RECIPIENT = 'info@menteecollege.com';
    var $ = function (id) { return document.getElementById(id); };
    var emailForm = $('email-form');
    var callForm = $('call-form');
    if (!emailForm || !callForm) return;

    // main.js turns every <select> into a "nice-select" widget; keep the
    // native selects here so they match the design and stay accessible.
    if (window.jQuery && jQuery.fn.niceSelect) {
        jQuery('.ri select').niceSelect('destroy');
    }

    function selectMode(mode) {
        var isEmail = mode === 'email';
        $('choose-email').setAttribute('aria-pressed', String(isEmail));
        $('choose-call').setAttribute('aria-pressed', String(!isEmail));
        $('email-panel').hidden = !isEmail;
        $('call-panel').hidden = isEmail;
    }
    $('choose-email').addEventListener('click', function () { selectMode('email'); });
    $('choose-call').addEventListener('click', function () { selectMode('call'); });

    function trimmed(form, name) {
        return form.elements[name] ? form.elements[name].value.trim() : '';
    }

    function programLabel(select) {
        return select.value ? select.options[select.selectedIndex].text : '';
    }

    function validateEmailForm() {
        var email = $('email-address'), confirm = $('confirm-email'), msg = $('match-message');
        var match = email.value.trim().toLowerCase() === confirm.value.trim().toLowerCase();
        confirm.setCustomValidity(confirm.value && !match ? 'Email addresses do not match.' : '');
        confirm.setAttribute('aria-invalid', String(Boolean(confirm.value && !match)));
        msg.textContent = confirm.value ? (match ? 'Email addresses match.' : 'Email addresses do not match. Please try again.') : '';
        msg.classList.toggle('ok', match);
        emailForm.querySelector('.ri-submit').disabled = !emailForm.checkValidity() || !trimmed(emailForm, 'name');
    }

    function validateCallForm() {
        var phone = $('phone'), enough = phone.value.replace(/\D/g, '').length >= 7;
        phone.setCustomValidity(phone.value && !enough ? 'Please enter a valid phone number.' : '');
        phone.setAttribute('aria-invalid', String(Boolean(phone.value && !enough)));
        callForm.querySelector('.ri-submit').disabled = !callForm.checkValidity() || !trimmed(callForm, 'name');
    }

    function openEmail(subject, lines) {
        var body = lines.join('\n').replace(/\r?\n/g, '\r\n');
        window.location.href = 'mailto:' + RECIPIENT +
            '?subject=' + encodeURIComponent(subject) +
            '&body=' + encodeURIComponent(body);
    }

    // We can't tell whether the email was sent, so don't claim it was,
    // and keep what they typed.
    function showNotice(form) {
        var notice = form.querySelector('.ri-notice');
        notice.innerHTML = 'Your request isn\'t sent yet. Press <b>Send</b> in the email that just opened. ' +
            'If nothing opened, email <a href="mailto:' + RECIPIENT + '">' + RECIPIENT + '</a> ' +
            'or call <a href="tel:+17709315020">(770) 931-5020</a>.';
        notice.hidden = false;
    }

    [[emailForm, validateEmailForm], [callForm, validateCallForm]].forEach(function (pair) {
        var form = pair[0], validate = pair[1];
        form.addEventListener('input', function () { form.querySelector('.ri-notice').hidden = true; validate(); });
        form.addEventListener('change', validate);
    });

    emailForm.addEventListener('submit', function (e) {
        e.preventDefault();
        validateEmailForm();
        if (!emailForm.reportValidity()) return;
        var program = programLabel($('email-program'));
        openEmail('Program information request - ' + program, [
            'Please email me program information.',
            '',
            'Name: ' + trimmed(emailForm, 'name'),
            'Program of interest: ' + program,
            'Email: ' + trimmed(emailForm, 'email')
        ]);
        showNotice(emailForm);
    });

    callForm.addEventListener('submit', function (e) {
        e.preventDefault();
        validateCallForm();
        if (!callForm.reportValidity()) return;
        var program = programLabel($('call-program'));
        openEmail('Callback request from ' + trimmed(callForm, 'name') + ' - ' + program, [
            'Please call me back.',
            '',
            'Name: ' + trimmed(callForm, 'name'),
            'Program of interest: ' + program,
            'Phone: ' + trimmed(callForm, 'phone'),
            'Email: ' + (trimmed(callForm, 'email') || 'Not given'),
            'Preferred callback time: ' + (trimmed(callForm, 'preferred_callback_time') || 'Anytime'),
            '',
            'How can we help:',
            trimmed(callForm, 'question') || 'Not given'
        ]);
        showNotice(callForm);
    });

    validateEmailForm();
    validateCallForm();
})();
