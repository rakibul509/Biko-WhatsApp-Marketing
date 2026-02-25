# WhatsApp Bulk Sender Pro

A professional, full-stack WhatsApp bulk messaging application built with React, Express, and Baileys.

## Features

- **WhatsApp Integration**: Connect via QR code using the Baileys library.
- **Bulk Messaging**: Send personalized messages to multiple recipients.
- **CSV Support**: Upload recipients via CSV with smart header detection and fallback parsing.
- **Attachments**: Support for sending images and documents.
- **Live Monitoring**: Real-time log panel to track connection status and message delivery.
- **Campaign Progress**: Visual progress tracking for active campaigns.
- **Personalization**: Use `{name}` in your message template to personalize messages.

## Tech Stack

- **Frontend**: React 19, Tailwind CSS, Lucide React, Motion.
- **Backend**: Node.js, Express, Socket.io.
- **WhatsApp Library**: `@whiskeysockets/baileys`.
- **Build Tool**: Vite.

## Getting Started

### Prerequisites

- Node.js (v18 or higher)
- npm

### Installation

1. Clone the repository:
   ```bash
   git clone <your-repo-url>
   cd whatsapp-bulk-sender
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Start the development server:
   ```bash
   npm run dev
   ```

4. Open your browser and navigate to `http://localhost:3000`.

## Deployment to GitHub

To push this code to your own GitHub repository:

1. Create a new repository on GitHub.
2. Open your terminal in the project root.
3. Initialize git (if not already done):
   ```bash
   git init
   ```
4. Add all files:
   ```bash
   git add .
   ```
5. Commit your changes:
   ```bash
   git commit -m "Initial commit: WhatsApp Bulk Sender Pro"
   ```
6. Link to your GitHub repository:
   ```bash
   git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPO_NAME.git
   ```
7. Push the code:
   ```bash
   git push -u origin main
   ```

## Server Deployment

Since this is a full-stack application with a persistent WhatsApp session, it is recommended to deploy it to a platform that supports persistent storage and long-running processes, such as:

- **Railway.app**
- **Render.com**
- **DigitalOcean Droplet**
- **Heroku**

### Environment Variables

Ensure you set any necessary environment variables in your deployment platform.

## License

SPDX-License-Identifier: Apache-2.0
