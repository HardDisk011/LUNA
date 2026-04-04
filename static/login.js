const loginForm = document.getElementById("loginForm");
const loginButton = document.getElementById("loginButton")

function checkLoginForm() {
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value.trim();

    loginButton.disabled = !(email && password);
}

loginForm.addEventListener("input", checkLoginForm);