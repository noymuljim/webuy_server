require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { MongoClient, ObjectId } = require('mongodb');
const { initializeApp, cert } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const matchProduct = require('./banglish');

const app = express();
const port = process.env.PORT || 3000;

// Firebase
const decodedKey = Buffer.from(process.env.FB_SERVICE_KEY, 'base64').toString('utf8');
initializeApp({
  credential: cert(JSON.parse(decodedKey)),
});

app.use(express.json());
app.use(cors());

// MongoDB (driver connects on first query)
const client = new MongoClient(
  `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@simple-curd-server.rjfvned.mongodb.net/`
);
const db = client.db('WeBuy');
const productCollection = db.collection('products');
const userCollection = db.collection('users');
const oderCollection = db.collection('orders');

// middleware
const verifyFBToken = async (req, res, next) => {
  const token = req.headers.authorization;
  if (!token) {
    return res.status(401).send({ message: 'unauthorize access' });
  }

  try {
    const tokenId = token.split(' ')[1];
    const decoded = await getAuth().verifyIdToken(tokenId);
    req.decodedEmail = decoded.email;
    next();
  } catch (err) {
    return res.status(401).send({ message: 'unauthorize access' });
  }
};

const verifyAdmin = async (req, res, next) => {
  try {
    const user = await userCollection.findOne({ email: req.decodedEmail });
    if (!user || user.role !== 'admin') {
      return res.status(403).send({ message: 'forbidden access' });
    }
    next();
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Could not check role' });
  }
};

app.get('/', (req, res) => {
  res.send('Hello webuy!');
});

// products
app.post('/product', verifyFBToken, verifyAdmin, async (req, res) => {
  const result = await productCollection.insertOne(req.body);
  res.send(result);
});

app.get('/products', async (req, res) => {
  const searchText = String(req.query.searchText || '').trim().slice(0, 50);

  let result = await productCollection.find().sort({ createdAt: -1 }).toArray();
  if (searchText) {
    result = result.filter((product) => matchProduct(product, searchText));
  }
  res.send(result);
});

app.get('/products/:id', async (req, res) => {
  const product = await productCollection.findOne({ _id: new ObjectId(req.params.id) });
  res.send(product);
});

app.patch('/products/:id', verifyFBToken, verifyAdmin, async (req, res) => {
  const { name, categories, variants } = req.body;

  if (!ObjectId.isValid(req.params.id) || !name || !Array.isArray(variants) || variants.length === 0) {
    return res.status(400).send({ message: 'Invalid product data' });
  }

  const result = await productCollection.updateOne(
    { _id: new ObjectId(req.params.id) },
    { $set: { name, categories, variants, updatedAt: new Date() } }
  );
  res.send(result);
});

app.delete('/products/:id', verifyFBToken, verifyAdmin, async (req, res) => {
  const result = await productCollection.deleteOne({ _id: new ObjectId(req.params.id) });
  res.send(result);
});

// users
app.post('/users', async (req, res) => {
  const user = req.body;
  user.role = 'user';
  user.createdAt = new Date();

  const userExist = await userCollection.findOne({ email: user.email });
  if (userExist) {
    return res.send({ message: 'user exist' });
  }

  const result = await userCollection.insertOne(user);
  res.send(result);
});

app.get('/users/:email/role', verifyFBToken, async (req, res) => {
  const email = req.params.email;
  if (email !== req.decodedEmail) {
    return res.status(403).send({ message: 'forbidden access' });
  }
  const user = await userCollection.findOne({ email });
  res.send({ role: user?.role || 'user' });
});

app.get('/users', verifyFBToken, verifyAdmin, async (req, res) => {
  const searchText = req.query.searchText;
  const query = {};

  if (searchText) {
    query.$or = [
      { displayName: { $regex: searchText, $options: 'i' } },
      { email: { $regex: searchText, $options: 'i' } },
    ];
  }

  const result = await userCollection.find(query).sort({ createdAt: -1 }).toArray();
  res.send(result);
});

app.patch('/users/:id/role', verifyFBToken, verifyAdmin, async (req, res) => {
  const result = await userCollection.updateOne(
    { _id: new ObjectId(req.params.id) },
    { $set: { role: req.body.role } }
  );
  res.send(result);
});

// orders
app.post('/orders', verifyFBToken, async (req, res) => {
  try {
    const { _id, ...order } = req.body;
    const result = await oderCollection.insertOne({
      ...order,
      userEmail: req.decodedEmail, // from token, not client
      status: 'pending',
      createdAt: new Date(),
    });
    res.send(result);
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Could not place order' });
  }
});

app.get('/orders', verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const result = await oderCollection.find().sort({ createdAt: -1 }).toArray();
    res.send(result);
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Could not load orders' });
  }
});

app.get('/my-orders', verifyFBToken, async (req, res) => {
  try {
    const result = await oderCollection
      .find({ userEmail: req.decodedEmail })
      .sort({ createdAt: -1 })
      .toArray();
    res.send(result);
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Could not load orders' });
  }
});

app.patch('/orders/:id/cancel-request', verifyFBToken, async (req, res) => {
  const filter = { _id: new ObjectId(req.params.id), userEmail: req.decodedEmail };

  const order = await oderCollection.findOne(filter);
  if (!order) {
    return res.status(404).send({ message: 'Order not found' });
  }

  const allowedStatuses = ['pending', 'ordered', 'under review', 'under_review'];
  if (!allowedStatuses.includes(order.status)) {
    return res.status(400).send({
      message: `Cannot request cancellation when status is "${order.status}"`,
    });
  }

  const result = await oderCollection.updateOne(filter, {
    $set: {
      status: 'cancel_requested',
      cancelReason: req.body?.reason || 'Requested by customer',
      cancelRequestedAt: new Date(),
    },
  });
  res.send(result);
});

app.patch('/orders/:id/status', verifyFBToken, verifyAdmin, async (req, res) => {
  const { status } = req.body;
  const result = await oderCollection.updateOne(
    { _id: new ObjectId(req.params.id) },
    {
      $set: {
        status,
        ...(status === 'cancelled' ? { cancelledAt: new Date() } : {}),
      },
    }
  );
  res.send(result);
});

// admin stats
app.get('/admin/stats', verifyFBToken, verifyAdmin, async (req, res) => {
  try {
    const { from, to } = req.query; // YYYY-MM-DD, Bangladesh time
    const range = {};
    if (from) range.$gte = new Date(`${from}T00:00:00+06:00`);
    if (to) range.$lte = new Date(`${to}T23:59:59.999+06:00`);
    if (Object.values(range).some((d) => isNaN(d))) {
      return res.status(400).send({ message: 'Invalid date' });
    }
    const match = from || to ? { createdAt: range } : {};

    const [byStatus, daily, totalProducts] = await Promise.all([
      oderCollection.aggregate([
        { $match: match },
        { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$subtotal' } } },
      ]).toArray(),
      oderCollection.aggregate([
        { $match: { ...match, status: { $ne: 'cancelled' } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: { $toDate: '$createdAt' }, timezone: 'Asia/Dhaka' } },
            revenue: { $sum: '$subtotal' },
            orders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
      ]).toArray(),
      productCollection.countDocuments(),
    ]);

    const count = (...list) =>
      byStatus.filter((s) => list.includes(s._id)).reduce((sum, s) => sum + s.count, 0);

    res.send({
      totalProducts,
      confirmed: count('confirmed', 'on the way', 'delivered'),
      cancelled: count('cancelled'),
      pending: count('pending'),
      revenue: byStatus.filter((s) => s._id !== 'cancelled').reduce((sum, s) => sum + s.amount, 0),
      daily: daily.map((d) => ({ date: d._id, revenue: d.revenue, orders: d.orders })),
    });
  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Could not load stats' });
  }
});

// local only; Vercel uses the export
if (!process.env.VERCEL) {
  app.listen(port, () => console.log(`Server running on port ${port}`));
}

module.exports = app;