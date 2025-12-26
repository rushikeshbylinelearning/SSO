// /backend/scripts/cleanup-credentials.js

const mongoose = require('mongoose');
const AppCredential = require('../src/models/AppCredential');
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const cleanup = async () => {
  const dbUri = process.env.DB_URI || process.env.MONGO_URI;

  if (!dbUri) {
    console.error('❌ Database connection string not found in .env file.');
    process.exit(1);
  }

  try {
    console.log('🔄 Connecting to the database...');
    await mongoose.connect(dbUri);
    console.log('✅ Database connected successfully.');

    console.log('🗑️  Looking for old app credentials to delete...');
    const result = await AppCredential.deleteMany({});
    
    if (result.deletedCount > 0) {
      console.log(`✅ Successfully deleted ${result.deletedCount} old app credential(s).`);
    } else {
      console.log('ℹ️ No old app credentials found to delete.');
    }

    console.log('🔴 Disconnecting from the database.');
    await mongoose.disconnect();
    process.exit(0);

  } catch (error) {
    console.error('❌ An error occurred during the cleanup process:', error);
    await mongoose.disconnect();
    process.exit(1);
  }
};

cleanup();