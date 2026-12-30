// "Ask a Question" form. There is no backend endpoint for it, so submitting
// opens the visitor's own email app with the question filled in.
(function () {
    var RECIPIENT = 'info@menteecollege.com';
    var form = document.getElementById('questionForm');
    if (!form) return;
    var status = form.querySelector('.question-form-status');

    function value(name) {
        return form.elements[name].value.trim();
    }

    // "required" accepts text that is only spaces, so check the trimmed value.
    function checkBlank(name, message) {
        form.elements[name].setCustomValidity(value(name) ? '' : message);
    }

    form.addEventListener('input', function (e) {
        e.target.setCustomValidity('');
    });

    form.addEventListener('submit', function (e) {
        e.preventDefault();
        checkBlank('name', 'Please enter your name.');
        checkBlank('question', 'Please enter your question.');
        if (!form.reportValidity()) return;

        var program = value('program');
        var subject = 'Website question from ' + value('name') + (program ? ' - ' + program : '');
        var body = [
            'Name: ' + value('name'),
            'Email: ' + value('email'),
            'Phone: ' + (value('phone') || 'Not given'),
            'Program: ' + (program || 'Not sure / general question'),
            '',
            'Question:',
            value('question')
        ].join('\n').replace(/\r?\n/g, '\r\n');

        window.location.href = 'mailto:' + RECIPIENT +
            '?subject=' + encodeURIComponent(subject) +
            '&body=' + encodeURIComponent(body);

        // We can't tell whether the email was sent, so don't claim it was,
        // and keep what they typed.
        status.innerHTML = 'Your question isn\'t sent yet. Press <b>Send</b> in the email that just opened. ' +
            'If nothing opened, email <a href="mailto:' + RECIPIENT + '">' + RECIPIENT + '</a> ' +
            'or call <a href="tel:+17709315020">(770) 931-5020</a>.';
    });
})();
