const Messages = require('../models/messages');
const clientModel = require('../models/clients');
const Dialogflow = require('../models/dialogflow');
const Chatgpt = require('../models/chatgpt');
const VERIFY_TOKEN = process.env.VERIFY_TOKEN;
const Redis = require('../config/redis');

const apiVerification = async (req, res) => {
    try {
        console.log('query',req.query)
        const {
            'hub.mode': mode,
            'hub.verify_token': token,
            'hub.challenge': challenge
        } = req.query
        if(mode && token && mode === 'subscribe' && token === VERIFY_TOKEN){
            return res.status(200).send(challenge);
        } else {
            return res.status(403).send('unauthorized');
        }
    } catch (error) {
        return req.status(500).send(error)
    }
}

const messageInfo = async (req, res) => {
    const redis = await Redis();
    console.log('body', JSON.stringify(req.body.entry));
    const body = req.body.entry[0].changes[0];
    const {
        value: {
            contacts,
            messages
        }
    } = body;
    if(!messages) return res.status(200).send();
    const {
        profile: {
            name: wsName
        }
    } = contacts[0]
    const {
        from: phoneNumber,
        id: messageId,
        type
    } = messages[0]

    let messageText = ''
    switch (type) {
        case 'text':
            messageText = messages[0]?.text?.body
            break;
        case 'interactive':
            const interactiveType = messages[0]?.interactive.type;
            if(interactiveType === 'button_reply') messageText = messages[0]?.interactive?.button_reply.title;
            if(interactiveType === 'list_reply') messageText = messages[0]?.interactive?.list_reply.title;
            break
        default:
            return res.status(200).send('Type not supported')
    }
    const formatNumber = phoneNumber.slice(0,2)+phoneNumber.slice(3);
    const formatMessage = messageText.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    await clientModel.verifyStoreClient(formatNumber, wsName, messageText);

    const activeToolKey = `${formatNumber}:tool`;
    const conextKey = `${formatNumber}:context`;
    const gptContextKey = `${phoneNumber}:chatgpt:context`;

    let activeTool;
    if(formatMessage === 'menu'){
        await redis.del(activeToolKey);
        await redis.del(conextKey);
        await redis.del(gptContextKey);
    } else {
        activeTool = await redis.get(activeToolKey);
    } 
    console.log('activeTool',activeTool)
    if(activeTool === 'dialogflow') {
        await Dialogflow.dialogflowProccess(messageText, formatNumber, messageId)
    } else if (activeTool === 'chatgpt'){
        await Chatgpt.chatgpt(messageText, formatNumber, messageId);
    } else {
        await Messages.sendMessageSteps(formatMessage, formatNumber, messageId);
    }

    return res.status(200).send()
}

module.exports = {
    apiVerification,
    messageInfo
}