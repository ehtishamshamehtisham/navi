require("dotenv").config();

async function testHostyIndia() {
  try {
    const response = await fetch(
      "https://reseller.hostyindia.com/api/v1/?action=balance",
      {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "X-Hosty-Reseller-Id": process.env.HOSTY_RESELLER_ID,
          "X-Hosty-Api-Key": process.env.HOSTY_API_KEY,
          "X-Hosty-Api-Secret": process.env.HOSTY_API_SECRET,
        },
      }
    );

    const data = await response.json();

    console.log("HTTP Status:", response.status);
    console.log("API Response:", data);
  } catch (error) {
    console.error("Request failed:", error.message);
  }
}

testHostyIndia();

