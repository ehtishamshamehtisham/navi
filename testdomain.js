
require("dotenv").config();

async function checkDomain(domain) {
    try {
        const response = await fetch(
            "https://reseller.hostyindia.com/api/v1/?action=check",
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "X-Hosty-Reseller-Id": process.env.HOSTY_RESELLER_ID,
                    "X-Hosty-Api-Key": process.env.HOSTY_API_KEY,
                    "X-Hosty-Api-Secret": process.env.HOSTY_API_SECRET,
                },
                body: JSON.stringify({ domain }),
            }
        );

        const data = await response.json();

        console.log("HTTP Status:", response.status);
        console.log("Domain:", data.domain ?? domain);
        console.log("Available:", data.is_available);
        console.log("Registration price:", data.price);
        console.log("Renewal price:", data.renew_price);
        console.log("Currency:", data.currency);
        console.log("Message:", data.message);
    } catch (error) {
        console.error("Request failed:", error.message);
    }
}

checkDomain("webnavi-test-2026-unique.in");
