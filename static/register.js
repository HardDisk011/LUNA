const registerForm = document.getElementById("registerForm");
const registerButton = document.getElementById("registerButton");

function checkRegisterForm() {
    const name = document.getElementById("name").value.trim();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value.trim();
    const confirmPassword = document.getElementById("confirm_password").value.trim();

    registerButton.disabled = !(name && email && password && confirmPassword);
}

registerForm.addEventListener("input", checkRegisterForm);